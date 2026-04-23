import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { PipelineStage, VideoFull, VideoStatus } from '@vidlore/shared';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { hashFile } from '../lib/hash.js';
import {
  createVideo,
  findVideoByHash,
  findVideoById,
  getStageCompletionFlags,
  getTranscriptData,
  getVideoFull,
  updateVideo,
} from '../db/videoRepo.js';
import { jobQueue } from '../queue/jobQueue.js';
import { extractAudio } from './audio.js';
import { transcribeAudio } from './transcribe.js';
import { translateSegments } from './translate.js';
import { chunkSegments, applyTranslations, type SegmentChunk } from './chunk.js';
import { embedAndPersistChunks } from './embed.js';
import { summarizeTranscript } from './summarize.js';

/**
 * Cada etapa com seu peso no progresso total (soma = 100).
 * Valores afinados pra matchar o custo real (transcribe >> tudo).
 */
const STAGES: ReadonlyArray<{ stage: PipelineStage; weight: number }> = [
  { stage: 'audio', weight: 5 },
  { stage: 'transcribe', weight: 40 },
  { stage: 'translate', weight: 15 },
  { stage: 'chunk', weight: 5 },
  { stage: 'embed', weight: 20 },
  { stage: 'summarize', weight: 15 },
];

function processedDirOf(id: string): string {
  return join(env.VIDEOS_DIR, 'processed', id);
}

// ─────────────────────────────────────────────────────────────
// Cancelamento
//
// Estado em memória, não persistido. Se a API reiniciar, o "zombie cleanup"
// no boot (failStuckVideos) já cuida de marcar como failed — não precisa
// sobreviver a restarts. Usamos Error nomeado pra o catch central
// distinguir cancel do user de qualquer outra falha.
// ─────────────────────────────────────────────────────────────

const pendingCancellations = new Set<string>();

class PipelineCancelledError extends Error {
  constructor() {
    super('Processamento cancelado pelo usuário.');
    this.name = 'PipelineCancelledError';
  }
}

/** Registra um pedido de cancelamento; o pipeline honra entre stages. */
export function requestCancel(id: string): void {
  pendingCancellations.add(id);
}

/**
 * Checa a flag. Chamado no início de cada stage. Se true, lança
 * PipelineCancelledError — o catch central traduz pra status=failed com
 * mensagem dedicada e limpa o set.
 */
function throwIfCancelled(id: string): void {
  if (pendingCancellations.has(id)) {
    throw new PipelineCancelledError();
  }
}

function stageProgressBase(stage: PipelineStage): number {
  let acc = 0;
  for (const s of STAGES) {
    if (s.stage === stage) return acc;
    acc += s.weight;
  }
  return acc;
}

function stageProgressEnd(stage: PipelineStage): number {
  const base = stageProgressBase(stage);
  const weight = STAGES.find((s) => s.stage === stage)?.weight ?? 0;
  return Math.min(100, base + weight);
}

// ─────────────────────────────────────────────────────────────
// API pública
// ─────────────────────────────────────────────────────────────

export async function enqueueProcessing(fileName: string): Promise<{
  id: string;
  status: VideoStatus;
}> {
  const sourcePath = join(env.VIDEOS_DIR, fileName);
  if (!existsSync(sourcePath)) {
    throw new Error(`file not found in VIDEOS_DIR: ${fileName}`);
  }

  const hash = await hashFile(sourcePath);

  const existing = findVideoByHash(hash);
  if (existing) {
    if (existing.status === 'failed') {
      // Retry automático: reaproveita o tmpDir + o que já estiver no DB.
      logger.info({ id: existing.id, hash }, 'video was failed — auto-retrying');
      return retryVideo(existing.id, sourcePath);
    }
    logger.info({ id: existing.id, hash }, 'video already indexed, skipping');
    return { id: existing.id, status: existing.status };
  }

  const id = randomUUID();
  const processedDir = processedDirOf(id);
  createVideo({ id, file_name: fileName, file_hash: hash, path: processedDir });

  void jobQueue.add(() => runPipeline(id, sourcePath));

  return { id, status: 'queued' };
}

/**
 * Re-enfileira um vídeo existente. O pipeline é idempotente: cada stage pula
 * seu trabalho se a saída já está em disco/DB. Exige que o arquivo fonte
 * exista em VIDEOS_DIR (se sumiu, o retry falha cedo).
 */
export async function retryVideo(
  id: string,
  sourcePathHint?: string,
): Promise<{ id: string; status: VideoStatus }> {
  const video = findVideoById(id);
  if (!video) throw new Error(`video not found: ${id}`);
  if (video.status === 'processing' || video.status === 'queued') {
    return { id, status: video.status };
  }

  const sourcePath = sourcePathHint ?? join(env.VIDEOS_DIR, video.file_name);
  if (!existsSync(sourcePath)) {
    throw new Error(
      `source file missing: ${video.file_name} (esperado em ${env.VIDEOS_DIR})`,
    );
  }

  updateVideo(id, { status: 'queued', error: null });
  void jobQueue.add(() => runPipeline(id, sourcePath));
  return { id, status: 'queued' };
}

// ─────────────────────────────────────────────────────────────
// Execução do pipeline
// ─────────────────────────────────────────────────────────────

async function runPipeline(id: string, sourcePath: string): Promise<void> {
  const video = findVideoById(id);
  if (!video) return;

  const finalDir = processedDirOf(id);
  const tmpDir = `${finalDir}.tmp`;

  try {
    // Se o user cancelou enquanto o job estava em queued, detecta aqui antes
    // de começar qualquer trabalho pesado.
    throwIfCancelled(id);
    updateVideo(id, { status: 'processing', progress: 0, error: null });

    // Snapshot do que já ficou pronto em execuções anteriores. Cada stage
    // decide se pula com base nestes flags. audio + transcribe continuam
    // sempre rodando pois já são idempotentes via cache em disco (e a gente
    // precisa dos `segments` do whisper pro chunk de qualquer jeito).
    const done = getStageCompletionFlags(id);
    if (done) {
      logger.info({ id, done }, 'resume snapshot');
    }

    // Garante workDir existente (idempotente: pode ser retomada).
    mkdirSync(tmpDir, { recursive: true });
    const videoInWorkdir = join(tmpDir, video.file_name);
    if (!existsSync(videoInWorkdir)) {
      copyFileSync(sourcePath, videoInWorkdir);
    }

    // 1 — AUDIO (extractAudio faz cache em disco; reexec é no-op)
    throwIfCancelled(id);
    setStage(id, 'audio');
    const { audioPath, durationS } = await extractAudio(videoInWorkdir, tmpDir);
    updateVideo(id, { duration_s: durationS || null, progress: stageProgressEnd('audio') });

    // 2 — TRANSCRIBE (transcribe.ts faz cache em disco; reexec é no-op)
    throwIfCancelled(id);
    setStage(id, 'transcribe');
    // Whisper não streama progresso; simulamos um heartbeat linear com ETA
    // baseado no tempo de áudio. Dá sinal de vida na UI durante stages longas.
    const heartbeat = startHeartbeat(id, 'transcribe', durationS);
    let transcription;
    try {
      transcription = await transcribeAudio(audioPath, tmpDir);
    } finally {
      heartbeat.stop();
    }
    updateVideo(id, {
      transcript_orig: transcription.text,
      original_lang: transcription.language,
      duration_s: transcription.duration_s || durationS || null,
      progress: stageProgressEnd('transcribe'),
    });

    // 3 — TRANSLATE (por segmento; cache em disco segments_pt/en.json)
    throwIfCancelled(id);
    setStage(id, 'translate');

    const skipEmbed = !!(done?.hasChunksPt && done?.hasChunksEn);
    let transcriptPt: string;
    let transcriptEn: string;
    let ptSegTexts: string[] = [];
    let enSegTexts: string[] = [];

    const segPtPath = join(tmpDir, 'segments_pt.json');
    const segEnPath = join(tmpDir, 'segments_en.json');

    if (existsSync(segPtPath) && existsSync(segEnPath)) {
      ptSegTexts = JSON.parse(readFileSync(segPtPath, 'utf8')) as string[];
      enSegTexts = JSON.parse(readFileSync(segEnPath, 'utf8')) as string[];
      transcriptPt = ptSegTexts.join(' ').trim();
      transcriptEn = enSegTexts.join(' ').trim();
      if (!done?.hasTranslatePt || !done?.hasTranslateEn) {
        updateVideo(id, { transcript_pt: transcriptPt, transcript_en: transcriptEn });
      }
      logger.info({ id }, 'translate: loaded from disk cache');
    } else if (skipEmbed && done?.hasTranslatePt && done?.hasTranslateEn) {
      // Chunks já existem e só precisamos do texto completo pra summary
      const cached = getTranscriptData(id);
      transcriptPt = cached?.transcript_pt ?? '';
      transcriptEn = cached?.transcript_en ?? '';
      logger.info({ id }, 'translate: skipped (chunks + DB cache ok)');
    } else {
      [ptSegTexts, enSegTexts] = await Promise.all([
        translateSegments(transcription.segments, 'pt-BR', transcription.language),
        isSameLang(transcription.language, 'en')
          ? Promise.resolve(transcription.segments.map((s) => s.text))
          : translateSegments(transcription.segments, 'en-US', transcription.language),
      ]);
      writeFileSync(segPtPath, JSON.stringify(ptSegTexts), 'utf8');
      writeFileSync(segEnPath, JSON.stringify(enSegTexts), 'utf8');
      transcriptPt = ptSegTexts.join(' ').trim();
      transcriptEn = enSegTexts.join(' ').trim();
      updateVideo(id, { transcript_pt: transcriptPt, transcript_en: transcriptEn });
    }
    updateVideo(id, { progress: stageProgressEnd('translate') });

    // 4 — CHUNK (grupos de segmentos com texto de tradução por segmento)
    throwIfCancelled(id);
    setStage(id, 'chunk');
    let ptChunks: SegmentChunk[] = [];
    let enChunks: SegmentChunk[] = [];
    if (!skipEmbed) {
      const originalChunks = chunkSegments(transcription.segments);
      ptChunks = applyTranslations(originalChunks, ptSegTexts);
      enChunks = applyTranslations(originalChunks, enSegTexts);
    } else {
      logger.info({ id }, 'chunk: skipped (chunks já persistidos pras duas línguas)');
    }
    updateVideo(id, { progress: stageProgressEnd('chunk') });

    // 5 — EMBED (pt + en como dois índices separados; pula se ambos já embedados)
    throwIfCancelled(id);
    setStage(id, 'embed');
    if (!skipEmbed) {
      await embedAndPersistChunks(id, 'pt', ptChunks);
      await embedAndPersistChunks(id, 'en', enChunks);
    } else {
      logger.info({ id }, 'embed: skipped');
    }
    updateVideo(id, { progress: stageProgressEnd('embed') });

    // 6 — SUMMARIZE (pula se texto + estruturado já estão nas duas línguas)
    throwIfCancelled(id);
    setStage(id, 'summarize');
    const summariesDone = !!(
      done?.hasSummaryPt &&
      done?.hasSummaryEn &&
      done?.hasStructuredPt &&
      done?.hasStructuredEn
    );
    if (!summariesDone) {
      const [ptSum, enSum] = await Promise.all([
        summarizeTranscript(transcriptPt, 'pt-BR'),
        summarizeTranscript(transcriptEn, 'en-US'),
      ]);
      updateVideo(id, {
        summary_pt: ptSum.summary,
        summary_en: enSum.summary,
        structured_summary_pt: ptSum.structured,
        structured_summary_en: enSum.structured,
      });
    } else {
      logger.info({ id }, 'summarize: skipped (resumos já persistidos)');
    }
    updateVideo(id, { progress: stageProgressEnd('summarize') });

    // Finalização.
    updateVideo(id, {
      processed_at: Date.now(),
      stage: null,
      progress: 100,
      status: 'done',
    });

    const full = getVideoFull(id);
    if (full) writeVideoJson(tmpDir, full);

    // Rename atômico tmp → final.
    if (existsSync(finalDir)) rmSync(finalDir, { recursive: true, force: true });
    mkdirSync(dirname(finalDir), { recursive: true });
    renameSync(tmpDir, finalDir);

    // Conforme CLAUDE.md: vídeos processados vão pra ./videos/processed/.
    // O arquivo original em VIDEOS_DIR vira redundância (já existe uma cópia
    // dentro de processed/<id>/<file_name>). Apagar pra liberar a pasta raiz
    // e sair naturalmente da lista de "pending".
    try {
      if (existsSync(sourcePath)) rmSync(sourcePath, { force: true });
    } catch (err) {
      // Falha aqui não invalida o processamento — só polui VIDEOS_DIR.
      logger.warn({ err, id, sourcePath }, 'failed to remove source from VIDEOS_DIR');
    }

    logger.info({ id }, 'pipeline completed');
  } catch (err) {
    const cancelled = err instanceof PipelineCancelledError;
    const message = err instanceof Error ? err.message : String(err);
    if (cancelled) {
      logger.info({ id }, 'pipeline cancelled by user');
    } else {
      logger.error({ id, err }, 'pipeline failed');
    }
    updateVideo(id, { status: 'failed', error: message, stage: null });
    // Deixa o tmpDir pra retry manual. Remover é reversível via Delete UI.
  } finally {
    // Limpa a flag de cancelamento desse id — tenha terminado como cancelled,
    // failed ou done, a partir daqui não tem mais run em curso.
    pendingCancellations.delete(id);
  }
}

function setStage(id: string, stage: PipelineStage): void {
  updateVideo(id, { stage, progress: stageProgressBase(stage) });
  logger.info({ id, stage }, 'stage started');
}

/**
 * Simula progresso durante stages longas que não streamam (ex.: transcribe).
 * Avança linearmente do começo da stage em direção ao fim, estimando
 * velocidade de ~1x realtime (whisper base ≈ 0.1-0.2x; large-v3 ≈ 1-2x).
 * Para em 95% da stage pra não passar do cap — o valor final é setado pela
 * etapa quando ela efetivamente completa.
 */
function startHeartbeat(
  id: string,
  stage: PipelineStage,
  audioDurationS: number,
): { stop: () => void } {
  const base = stageProgressBase(stage);
  const end = stageProgressEnd(stage);
  const cap = base + Math.max(0, end - base) * 0.95;

  // ETA conservador: 1x realtime (assume CPU). Mínimo 30s pra vídeos curtos.
  const etaMs = Math.max(30_000, audioDurationS * 1000);
  const tickMs = 2_000;
  const started = Date.now();

  const interval = setInterval(() => {
    const elapsed = Date.now() - started;
    const ratio = Math.min(1, elapsed / etaMs);
    const next = Math.min(cap, base + (cap - base) * ratio);
    // Arredonda pra inteiro; evita updates redundantes se não avançou.
    updateVideo(id, { progress: Math.round(next) });
  }, tickMs);

  return {
    stop: () => clearInterval(interval),
  };
}

function isSameLang(source: string | null, target: 'pt' | 'en'): boolean {
  if (!source) return false;
  const s = source.toLowerCase();
  if (target === 'pt') return s === 'pt' || s.startsWith('pt-') || s === 'portuguese';
  return s === 'en' || s.startsWith('en-') || s === 'english';
}

function writeVideoJson(dir: string, full: VideoFull): void {
  const path = join(dir, 'video.json');
  writeFileSync(path, JSON.stringify(full, null, 2), 'utf8');
}
