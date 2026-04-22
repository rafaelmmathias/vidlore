import { readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { SUPPORTED_VIDEO_EXTENSIONS, type PendingVideo } from '@vidlore/shared';
import { getDb } from '../db/index.js';
import { env } from '../config/env.js';

const SUPPORTED = new Set<string>(SUPPORTED_VIDEO_EXTENSIONS.map((e) => e.toLowerCase()));

/**
 * Lista os arquivos físicos em VIDEOS_DIR que ainda não foram indexados
 * (nenhum registro com o mesmo file_name existe no DB).
 *
 * Nota: a dedup final, por conteúdo, é via sha256 no momento do processamento.
 * Aqui a gente só evita listar arquivos que obviamente já estão em processo
 * ou indexados pelo mesmo nome, pra UI ficar limpa.
 */
export function listPendingVideos(): PendingVideo[] {
  let entries: string[];
  try {
    entries = readdirSync(env.VIDEOS_DIR);
  } catch {
    return [];
  }

  const known = new Set(
    getDb()
      .prepare('SELECT file_name FROM videos')
      .all()
      .map((row) => (row as { file_name: string }).file_name),
  );

  const pending: PendingVideo[] = [];
  for (const name of entries) {
    // ignora a subpasta `processed/` e qualquer coisa com extensão não suportada.
    if (!SUPPORTED.has(extname(name).toLowerCase())) continue;
    if (known.has(name)) continue;

    const full = join(env.VIDEOS_DIR, name);
    try {
      const s = statSync(full);
      if (!s.isFile()) continue;
      pending.push({
        file_name: name,
        size_bytes: s.size,
        modified_at: Math.floor(s.mtimeMs),
      });
    } catch {
      // arquivo sumiu entre o readdir e o stat — ignora.
    }
  }

  return pending.sort((a, b) => b.modified_at - a.modified_at);
}
