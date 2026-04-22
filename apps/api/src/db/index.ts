import Database, { type Database as DB } from 'better-sqlite3';
import * as sqliteVec from 'sqlite-vec';
import { mkdirSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const MIGRATIONS_DIR = resolve(__dirname, 'migrations');

let _db: DB | null = null;

/**
 * Cria a virtual table de embeddings em runtime porque a dimensão
 * depende do modelo ativo (env.AI_EMBED_DIM). Se trocar de modelo,
 * rodar `pnpm reembed` vai recriar a tabela.
 */
function ensureVectorTable(db: DB, dim: number): void {
  db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS chunk_vec USING vec0(
      chunk_id INTEGER PRIMARY KEY,
      embedding FLOAT[${dim}]
    );
  `);
}

/** Aplica migrations ainda não aplicadas, em ordem alfabética. */
function runMigrations(db: DB): void {
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  // Primeira execução: a tabela _migrations ainda não existe — é criada
  // pela primeira migration (0001). Só consultamos ela depois de confirmar
  // que existe, senão aplicamos TUDO.
  const migrationsTableExists = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='_migrations'")
    .get();

  const applied = migrationsTableExists
    ? new Set(
        db
          .prepare('SELECT name FROM _migrations')
          .all()
          .map((row) => (row as { name: string }).name),
      )
    : new Set<string>();

  const pending = files.filter((f) => !applied.has(f));
  if (pending.length === 0) return;

  const tx = db.transaction((toApply: string[]) => {
    for (const name of toApply) {
      const sql = readFileSync(join(MIGRATIONS_DIR, name), 'utf8');
      db.exec(sql);
      db.prepare('INSERT INTO _migrations (name, applied_at) VALUES (?, ?)').run(name, Date.now());
      logger.info({ migration: name }, 'migration applied');
    }
  });
  tx(pending);
}

/** Inicializa (ou reusa) o singleton do DB. Idempotente. */
export function getDb(): DB {
  if (_db) return _db;

  mkdirSync(dirname(env.DB_PATH), { recursive: true });
  const firstBoot = !existsSync(env.DB_PATH);

  const db = new Database(env.DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('synchronous = NORMAL');

  // Carrega a extensão sqlite-vec.
  sqliteVec.load(db);

  runMigrations(db);
  ensureVectorTable(db, env.AI_EMBED_DIM);

  if (firstBoot) logger.info({ path: env.DB_PATH }, 'database initialized');
  _db = db;
  return db;
}

/** Fecha o DB (usado em shutdown e testes). */
export function closeDb(): void {
  if (_db) {
    _db.close();
    _db = null;
  }
}
