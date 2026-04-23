import type {
  LocalizedStructuredSummary,
  LocalizedSummary,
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
  // Colunas legadas (fase 1). Não são mais escritas, mas ficam aqui
  // pra compatibilidade de leitura histórica.
  summary: string | null;
  structured_summary: string | null;
  // Colunas bilíngues (fase 2+).
  summary_pt: string | null;
  summary_en: string | null;
  structured_summary_pt: string | null;
  structured_summary_en: string | null;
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

function parseStructured(raw: string | null): StructuredSummary | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StructuredSummary;
  } catch {
    return null;
  }
}

function rowToLocalizedSummary(row: VideoRow): LocalizedSummary {
  // Fallback p/ coluna legada: se summary_pt/en estiverem nulls mas summary tiver
  // algo, assumimos que é pt-BR (era o stub da fase 1).
  return {
    pt_br: row.summary_pt ?? row.summary ?? null,
    en_us: row.summary_en ?? null,
  };
}

function rowToLocalizedStructured(row: VideoRow): LocalizedStructuredSummary {
  return {
    pt_br: parseStructured(row.structured_summary_pt) ?? parseStructured(row.structured_summary),
    en_us: parseStructured(row.structured_summary_en),
  };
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
    summary: rowToLocalizedSummary(row),
    created_at: row.created_at,
    processed_at: row.processed_at,
  };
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
    structured_summary: rowToLocalizedStructured(row),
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
  summary_pt?: string | null;
  summary_en?: string | null;
  structured_summary_pt?: StructuredSummary | null;
  structured_summary_en?: StructuredSummary | null;
  processed_at?: number | null;
}

const STRUCTURED_KEYS = new Set(['structured_summary_pt', 'structured_summary_en']);

export function updateVideo(id: string, patch: UpdateVideoPatch): void {
  const fields: string[] = [];
  const values: unknown[] = [];

  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    fields.push(`${key} = ?`);
    if (STRUCTURED_KEYS.has(key) && value !== null) {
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
  // chunk_vec não tem FK (virtual table) — é limpo no pipeline antes de reembed.
}

/**
 * Marca como "failed" todo vídeo que ficou preso em `queued` ou `processing`.
 * Usado no boot da API pra higienizar zumbis deixados por um crash/kill
 * anterior (sem esse cleanup, o vídeo aparecia como "processando" pra sempre
 * e nem o botão "Tentar de novo" ficava visível).
 *
 * Retorna quantos registros foram atualizados.
 */
export function failStuckVideos(errorMessage: string): number {
  const info = getDb()
    .prepare(
      `UPDATE videos
         SET status = 'failed',
             error  = ?,
             stage  = NULL
       WHERE status IN ('queued', 'processing')`,
    )
    .run(errorMessage);
  return info.changes;
}

// ─────────────────────────────────────────────────────────────
// Helpers de resume — expõem o que já foi concluído pra pipeline
// poder pular stages já persistidas.
// ─────────────────────────────────────────────────────────────

export interface StageCompletionFlags {
  /** Coluna `transcript_orig` populada. */
  hasTranscript: boolean;
  /** transcript_pt populado. */
  hasTranslatePt: boolean;
  /** transcript_en populado. */
  hasTranslateEn: boolean;
  /** Pelo menos 1 chunk com language='pt' persistido. */
  hasChunksPt: boolean;
  /** Pelo menos 1 chunk com language='en' persistido. */
  hasChunksEn: boolean;
  /** summary_pt populado. */
  hasSummaryPt: boolean;
  /** summary_en populado. */
  hasSummaryEn: boolean;
  /** structured_summary_pt populado. */
  hasStructuredPt: boolean;
  /** structured_summary_en populado. */
  hasStructuredEn: boolean;
}

export function getStageCompletionFlags(id: string): StageCompletionFlags | null {
  const row = getDb()
    .prepare(
      `SELECT
         transcript_orig IS NOT NULL AND length(transcript_orig) > 0 AS t_orig,
         transcript_pt   IS NOT NULL AND length(transcript_pt)   > 0 AS t_pt,
         transcript_en   IS NOT NULL AND length(transcript_en)   > 0 AS t_en,
         summary_pt      IS NOT NULL AND length(summary_pt)      > 0 AS s_pt,
         summary_en      IS NOT NULL AND length(summary_en)      > 0 AS s_en,
         structured_summary_pt IS NOT NULL AS ss_pt,
         structured_summary_en IS NOT NULL AS ss_en
       FROM videos WHERE id = ?`,
    )
    .get(id) as
    | {
        t_orig: number;
        t_pt: number;
        t_en: number;
        s_pt: number;
        s_en: number;
        ss_pt: number;
        ss_en: number;
      }
    | undefined;
  if (!row) return null;

  const chunkCounts = getDb()
    .prepare(
      `SELECT language, COUNT(*) as c FROM chunks WHERE video_id = ? GROUP BY language`,
    )
    .all(id) as Array<{ language: 'original' | 'pt' | 'en'; c: number }>;
  const byLang = new Map(chunkCounts.map((r) => [r.language, r.c]));

  return {
    hasTranscript: !!row.t_orig,
    hasTranslatePt: !!row.t_pt,
    hasTranslateEn: !!row.t_en,
    hasChunksPt: (byLang.get('pt') ?? 0) > 0,
    hasChunksEn: (byLang.get('en') ?? 0) > 0,
    hasSummaryPt: !!row.s_pt,
    hasSummaryEn: !!row.s_en,
    hasStructuredPt: !!row.ss_pt,
    hasStructuredEn: !!row.ss_en,
  };
}

/** Lê transcript_orig + original_lang, usado pra retomar translate/chunk sem transcrever de novo. */
export function getTranscriptData(
  id: string,
): { text: string; language: string | null; transcript_pt: string; transcript_en: string } | null {
  const row = getDb()
    .prepare(
      `SELECT transcript_orig, original_lang, transcript_pt, transcript_en
       FROM videos WHERE id = ?`,
    )
    .get(id) as
    | {
        transcript_orig: string | null;
        original_lang: string | null;
        transcript_pt: string | null;
        transcript_en: string | null;
      }
    | undefined;
  if (!row || !row.transcript_orig) return null;
  return {
    text: row.transcript_orig,
    language: row.original_lang,
    transcript_pt: row.transcript_pt ?? '',
    transcript_en: row.transcript_en ?? '',
  };
}
