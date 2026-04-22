import type {
  PipelineStage,
  StructuredSummary,
  VideoFull,
  VideoStatus,
  VideoSummary,
} from '@vidlore/shared';
import { getDb } from './index.js';

/** Linha crua como está no SQLite. */
interface VideoRow {
  id: string;
  file_name: string;
  file_hash: string;
  duration_s: number | null;
  original_lang: string | null;
  status: VideoStatus;
  stage: PipelineStage | null;
  progress: number;
  error: string | null;
  path: string;
  transcript_orig: string | null;
  transcript_pt: string | null;
  transcript_en: string | null;
  summary: string | null;
  structured_summary: string | null;
  created_at: number;
  processed_at: number | null;
}

interface ChunkRow {
  id: number;
  video_id: string;
  start_ms: number;
  end_ms: number;
  language: 'original' | 'pt' | 'en';
  text: string;
}

function rowToSummary(row: VideoRow): VideoSummary {
  return {
    id: row.id,
    file_name: row.file_name,
    file_hash: row.file_hash,
    duration_s: row.duration_s,
    original_lang: row.original_lang,
    status: row.status,
    stage: row.stage,
    progress: row.progress,
    error: row.error,
    summary: row.summary,
    created_at: row.created_at,
    processed_at: row.processed_at,
  };
}

function parseStructuredSummary(raw: string | null): StructuredSummary {
  if (!raw) return { topics: [], key_insights: [], decisions: [], action_items: [] };
  try {
    return JSON.parse(raw) as StructuredSummary;
  } catch {
    return { topics: [], key_insights: [], decisions: [], action_items: [] };
  }
}

// ─────────────────────────────────────────────────────────────
// Reads
// ─────────────────────────────────────────────────────────────

export function listVideos(): VideoSummary[] {
  const rows = getDb()
    .prepare('SELECT * FROM videos ORDER BY created_at DESC')
    .all() as VideoRow[];
  return rows.map(rowToSummary);
}

export function findVideoById(id: string): VideoSummary | null {
  const row = getDb().prepare('SELECT * FROM videos WHERE id = ?').get(id) as VideoRow | undefined;
  return row ? rowToSummary(row) : null;
}

export function findVideoByHash(hash: string): VideoSummary | null {
  const row = getDb().prepare('SELECT * FROM videos WHERE file_hash = ?').get(hash) as
    | VideoRow
    | undefined;
  return row ? rowToSummary(row) : null;
}

export function getVideoFull(id: string): VideoFull | null {
  const row = getDb().prepare('SELECT * FROM videos WHERE id = ?').get(id) as VideoRow | undefined;
  if (!row) return null;

  const chunkRows = getDb()
    .prepare('SELECT * FROM chunks WHERE video_id = ? ORDER BY start_ms ASC')
    .all(id) as ChunkRow[];

  return {
    ...rowToSummary(row),
    transcripts: {
      original: row.transcript_orig ?? '',
      pt_br: row.transcript_pt ?? '',
      en_us: row.transcript_en ?? '',
    },
    structured_summary: parseStructuredSummary(row.structured_summary),
    chunks: chunkRows.map((c) => ({
      id: c.id,
      video_id: c.video_id,
      start_ms: c.start_ms,
      end_ms: c.end_ms,
      language: c.language,
      text: c.text,
    })),
  };
}

// ─────────────────────────────────────────────────────────────
// Writes
// ─────────────────────────────────────────────────────────────

export interface CreateVideoInput {
  id: string;
  file_name: string;
  file_hash: string;
  path: string;
}

export function createVideo(input: CreateVideoInput): VideoSummary {
  const now = Date.now();
  getDb()
    .prepare(
      `INSERT INTO videos (id, file_name, file_hash, status, progress, path, created_at)
       VALUES (?, ?, ?, 'queued', 0, ?, ?)`,
    )
    .run(input.id, input.file_name, input.file_hash, input.path, now);
  return findVideoById(input.id)!;
}

export interface UpdateVideoPatch {
  status?: VideoStatus;
  stage?: PipelineStage | null;
  progress?: number;
  error?: string | null;
  duration_s?: number | null;
  original_lang?: string | null;
  transcript_orig?: string | null;
  transcript_pt?: string | null;
  transcript_en?: string | null;
  summary?: string | null;
  structured_summary?: StructuredSummary | null;
  processed_at?: number | null;
}

export function updateVideo(id: string, patch: UpdateVideoPatch): void {
  const fields: string[] = [];
  const values: unknown[] = [];

  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    fields.push(`${key} = ?`);
    if (key === 'structured_summary' && value !== null) {
      values.push(JSON.stringify(value));
    } else {
      values.push(value);
    }
  }

  if (fields.length === 0) return;
  values.push(id);
  getDb()
    .prepare(`UPDATE videos SET ${fields.join(', ')} WHERE id = ?`)
    .run(...values);
}

export function deleteVideo(id: string): void {
  getDb().prepare('DELETE FROM videos WHERE id = ?').run(id);
  // chunks caem por ON DELETE CASCADE.
  // chunk_vec precisa ser limpo manualmente porque virtual tables
  // não suportam FK; Fase 2 cuida disso no pipeline de reprocessamento.
}
