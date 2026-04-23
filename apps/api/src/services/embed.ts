import { embedMany } from 'ai';
import type { ChunkLanguage } from '@vidlore/shared';
import { getDb } from '../db/index.js';
import { embedModel } from '../lib/ai/embed.js';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import type { SegmentChunk } from './chunk.js';

/**
 * Persiste chunks no DB e gera embeddings em batch, gravando na virtual table
 * `chunk_vec` (chunk_id = rowid na tabela `chunks`).
 *
 * - `videoId`: id do vídeo pai
 * - `lang`: 'pt' | 'en' | 'original' — identifica o idioma dos chunks
 * - `chunks`: lista de { start_ms, end_ms, text }
 *
 * Idempotente por vídeo+idioma: apaga qualquer chunk prévio naquele par antes
 * de inserir. Evita estado inconsistente se o stage rodar duas vezes.
 */
export async function embedAndPersistChunks(
  videoId: string,
  lang: ChunkLanguage,
  chunks: SegmentChunk[],
): Promise<number> {
  if (chunks.length === 0) return 0;

  const db = getDb();

  // Limpa chunks antigos desse (video, lang) — cascade no chunk_vec precisa
  // ser manual porque virtual tables não entendem FK.
  // Passa IDs como BigInt pro DELETE em chunk_vec (vec0 exige SQLITE_INTEGER;
  // ver comentário abaixo no insertVec).
  const oldIds = db
    .prepare('SELECT id FROM chunks WHERE video_id = ? AND language = ?')
    .all(videoId, lang)
    .map((r) => BigInt((r as { id: number }).id));

  if (oldIds.length > 0) {
    const placeholders = oldIds.map(() => '?').join(',');
    db.prepare(`DELETE FROM chunk_vec WHERE chunk_id IN (${placeholders})`).run(...oldIds);
    db.prepare(`DELETE FROM chunks WHERE id IN (${placeholders})`).run(...oldIds);
  }

  // Insere chunks e coleta os rowids.
  // IMPORTANTE: guardamos como bigint. O sqlite-vec valida `sqlite3_value_type`
  // estritamente como SQLITE_INTEGER no PK do vec0, e o better-sqlite3 binda
  // JS number via `sqlite3_bind_double` (vira SQLITE_FLOAT). Só BigInt vira
  // sqlite3_bind_int64. Em tabela normal o SQLite coage; no vec0 ele rejeita
  // com "Only integers are allows for primary key values".
  const insertChunk = db.prepare(
    'INSERT INTO chunks (video_id, start_ms, end_ms, language, text) VALUES (?, ?, ?, ?, ?)',
  );
  const insertVec = db.prepare('INSERT INTO chunk_vec (chunk_id, embedding) VALUES (?, ?)');

  const insertedIds: bigint[] = [];
  const tx = db.transaction(() => {
    for (const c of chunks) {
      const info = insertChunk.run(videoId, c.start_ms, c.end_ms, lang, c.text);
      insertedIds.push(BigInt(info.lastInsertRowid));
    }
  });
  tx();

  // Gera embeddings em batch. O SDK já lida com batch size do provider.
  logger.info({ videoId, lang, count: chunks.length }, 'generating embeddings');
  let embeddings: number[][];
  try {
    const result = await embedMany({
      model: embedModel(),
      values: chunks.map((c) => c.text),
    });
    embeddings = result.embeddings;
  } catch (err) {
    const cause = err instanceof Error && err.cause instanceof Error ? err.cause : null;
    const base = err instanceof Error ? err.message : String(err);
    const detail = cause ? ` (${cause.name}: ${cause.message})` : '';
    const hint =
      env.AI_EMBED_PROVIDER === 'local'
        ? ` — verifique se o serviço de embeddings está rodando em ${env.LOCAL_EMBED_BASE_URL}.`
        : '';
    throw new Error(`embed failed: ${base}${detail}${hint}`);
  }

  if (embeddings.length !== chunks.length) {
    throw new Error(
      `embedding count mismatch: expected ${chunks.length}, got ${embeddings.length}`,
    );
  }

  const insertVecTx = db.transaction(() => {
    for (let i = 0; i < embeddings.length; i++) {
      const vec = embeddings[i]!;
      if (vec.length !== env.AI_EMBED_DIM) {
        throw new Error(
          `embedding dim mismatch for chunk ${insertedIds[i]}: expected ${env.AI_EMBED_DIM}, got ${vec.length}. ` +
            'Verifique AI_EMBED_DIM no .env.',
        );
      }
      const buf = floatsToBlob(vec);
      insertVec.run(insertedIds[i], buf);
    }
  });
  insertVecTx();

  logger.info({ videoId, lang, count: chunks.length }, 'embeddings persisted');
  return chunks.length;
}

/** sqlite-vec aceita BLOB com Float32 little-endian. */
function floatsToBlob(values: number[]): Buffer {
  const arr = new Float32Array(values);
  return Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
}
