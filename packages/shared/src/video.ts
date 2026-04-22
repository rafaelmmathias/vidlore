import { z } from 'zod';

/** Status do pipeline de processamento. */
export const VideoStatus = z.enum(['queued', 'processing', 'done', 'failed']);
export type VideoStatus = z.infer<typeof VideoStatus>;

/** Etapas do pipeline, em ordem de execução. */
export const PipelineStage = z.enum([
  'audio',
  'transcribe',
  'translate',
  'chunk',
  'embed',
  'summarize',
]);
export type PipelineStage = z.infer<typeof PipelineStage>;

/** Idioma de um chunk/transcrição. */
export const ChunkLanguage = z.enum(['original', 'pt', 'en']);
export type ChunkLanguage = z.infer<typeof ChunkLanguage>;

/** Chunk semântico com timestamps. Embedding fica no DB, não trafega no JSON. */
export const Chunk = z.object({
  id: z.number().int(),
  video_id: z.string(),
  start_ms: z.number().int().nonnegative(),
  end_ms: z.number().int().nonnegative(),
  language: ChunkLanguage,
  text: z.string(),
});
export type Chunk = z.infer<typeof Chunk>;

/** Sumário estruturado (um idioma) gerado por LLM. */
export const StructuredSummary = z.object({
  topics: z.array(z.string()),
  key_insights: z.array(z.string()),
  decisions: z.array(z.string()),
  action_items: z.array(z.string()),
});
export type StructuredSummary = z.infer<typeof StructuredSummary>;

/** Resumo curto (5–10 frases) em pt-BR e en-US. Cada lado é null até ser gerado. */
export const LocalizedSummary = z.object({
  pt_br: z.string().nullable(),
  en_us: z.string().nullable(),
});
export type LocalizedSummary = z.infer<typeof LocalizedSummary>;

/** Resumo estruturado em pt-BR e en-US. */
export const LocalizedStructuredSummary = z.object({
  pt_br: StructuredSummary.nullable(),
  en_us: StructuredSummary.nullable(),
});
export type LocalizedStructuredSummary = z.infer<typeof LocalizedStructuredSummary>;

/** Transcrições completas em todos os idiomas suportados. */
export const Transcripts = z.object({
  original: z.string(),
  pt_br: z.string(),
  en_us: z.string(),
});
export type Transcripts = z.infer<typeof Transcripts>;

/** Resumo leve de um vídeo (listagem). */
export const VideoSummary = z.object({
  id: z.string(),
  file_name: z.string(),
  file_hash: z.string(),
  duration_s: z.number().nullable(),
  original_lang: z.string().nullable(),
  status: VideoStatus,
  stage: PipelineStage.nullable(),
  progress: z.number().int().min(0).max(100),
  error: z.string().nullable(),
  summary: LocalizedSummary,
  created_at: z.number().int(),
  processed_at: z.number().int().nullable(),
});
export type VideoSummary = z.infer<typeof VideoSummary>;

/** Payload completo de um vídeo (detalhe). */
export const VideoFull = VideoSummary.extend({
  transcripts: Transcripts,
  structured_summary: LocalizedStructuredSummary,
  chunks: z.array(Chunk),
});
export type VideoFull = z.infer<typeof VideoFull>;

/** Vídeo pendente (arquivo físico ainda não indexado). */
export const PendingVideo = z.object({
  file_name: z.string(),
  size_bytes: z.number().int().nonnegative(),
  modified_at: z.number().int(),
});
export type PendingVideo = z.infer<typeof PendingVideo>;

/** Status de processamento para polling. */
export const VideoStatusResponse = z.object({
  id: z.string(),
  status: VideoStatus,
  stage: PipelineStage.nullable(),
  progress: z.number().int().min(0).max(100),
  error: z.string().nullable(),
});
export type VideoStatusResponse = z.infer<typeof VideoStatusResponse>;

/** Request de processamento. */
export const ProcessVideoRequest = z.object({
  file_name: z.string().min(1),
});
export type ProcessVideoRequest = z.infer<typeof ProcessVideoRequest>;

/** Response de processamento (enfileirado). */
export const ProcessVideoResponse = z.object({
  id: z.string(),
  status: VideoStatus,
});
export type ProcessVideoResponse = z.infer<typeof ProcessVideoResponse>;

/** Extensões de vídeo suportadas. */
export const SUPPORTED_VIDEO_EXTENSIONS = [
  '.mp4',
  '.mkv',
  '.mov',
  '.avi',
  '.webm',
  '.m4v',
  '.mpg',
  '.mpeg',
  '.wmv',
  '.flv',
] as const;
