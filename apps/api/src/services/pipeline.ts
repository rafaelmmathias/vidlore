import { mkdirSync, writeFileSync, renameSync, existsSync, rmSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { PipelineStage, StructuredSummary, VideoFull } from '@vidlore/shared';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { hashFile } from '../lib/hash.js';
import {
  createVideo,
  findVideoByHash,
  findVideoById,
  getVideoFull,
  updateVideo,
} from '../db/videoRepo.js';
import { jobQueue } from '../queue/jobQueue.js';

/**
 * Representa cada etapa do pipeline com o peso relativo dela
 * no progresso total (soma = 100).
 */
const STAGES: ReadonlyArray<{ stage: PipelineStage; weight: number }> = [
  { stage: 'audio', weight: 5 },
  { stage: 'transcribe', weight: 40 },
  { stage: 'translate', weight: 15 },
  { stage: 'chunk', weight: 5 },
  { stage: 'embed', weight: 20 },
  { stage: 'summarize', weight: 15 },
];

function sleep(ms: number): Promise<void> {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

function processedDirOf(id: string): string {
  return join(env.VIDEOS_DIR, 'processed', id);
}

/**
 * Enfileira um vídeo pra processamento. Comportamentos:
 *  - Se já existir registro pro mesmo hash → retorna o existente (sem reprocessar).
 *  - Caso contrário cria registro `queued` e dispara o job em background.
 */
export async function enqueueProcessing(fileName: string): Promise<{
  id: string;
  status: 'queued' | 'done' | 'processing' | 'failed';
}> {
  const sourcePath = join(env.VIDEOS_DIR, fileName);
  if (!existsSync(sourcePath)) {
    throw new Error(`file not found in VIDEOS_DIR: ${fileName}`);
  }

  const hash = await hashFile(sourcePath);

  // Dedup por conteúdo.
  const existing = findVideoByHash(hash);
  if (existing) {
    logger.info({ id: existing.id, hash }, 'video already indexed, skipping');
    return { id: existing.id, status: existing.status };
  }

  const id = randomUUID();
  const processedDir = processedDirOf(id);
  createVideo({ id, file_name: fileName, file_hash: hash, path: processedDir });

  // Dispara em background — não bloqueia a resposta HTTP.
  void jobQueue.add(() => runPipeline(id, sourcePath));

  return { id, status: 'queued' };
}

/**
 * Executa o pipeline stub pra um vídeo.
 *
 * Fase 1 (stub): move o arquivo pra processed/<id>/, simula cada stage
 * com delay e grava um video.json com dados fake no formato final.
 * Fase 2: substituir este corpo por chamadas reais aos services.
 */
async function runPipeline(id: string, sourcePath: string): Promise<void> {
  const video = findVideoById(id);
  if (!video) return;

  const finalDir = processedDirOf(id);
  const tmpDir = `${finalDir}.tmp`;

  try {
    updateVideo(id, { status: 'processing', progress: 0, error: null });

    // Cria pasta temporária e move/copia o vídeo pra dentro.
    mkdirSync(tmpDir, { recursive: true });
    const destVideoPath = join(tmpDir, video.file_name);
    // Em Fase 1 copiamos (mais seguro durante dev). Em Fase 2 avaliar rename.
    copyFileSync(sourcePath, destVideoPath);

    let accumulated = 0;
    for (const { stage, weight } of STAGES) {
      updateVideo(id, { stage, progress: accumulated });
      logger.info({ id, stage }, 'stage started (stub)');
      await sleep(800);
      accumulated += weight;
      updateVideo(id, { progress: Math.min(accumulated, 100) });
    }

    // Gera conteúdo fake no formato final pra UI poder exercitar tudo.
    const structuredSummary: StructuredSummary = {
      topics: ['Tópico de exemplo A', 'Tópico de exemplo B'],
      key_insights: ['Insight fake 1', 'Insight fake 2'],
      decisions: [],
      action_items: ['Ação exemplo'],
    };

    updateVideo(id, {
      duration_s: 0,
      original_lang: 'pt',
      transcript_orig: `[STUB] Transcrição original de ${video.file_name}`,
      transcript_pt: `[STUB] Transcrição em português de ${video.file_name}`,
      transcript_en: `[STUB] English transcript of ${video.file_name}`,
      summary: '[STUB] Resumo curto do vídeo (5–10 frases na Fase 2).',
      structured_summary: structuredSummary,
      processed_at: Date.now(),
      stage: null,
      progress: 100,
      status: 'done',
    });

    // Grava video.json final em disco (formato completo).
    const full = getVideoFull(id);
    if (full) writeVideoJson(tmpDir, full);

    // Rename atômico tmp → final.
    if (existsSync(finalDir)) rmSync(finalDir, { recursive: true, force: true });
    mkdirSync(dirname(finalDir), { recursive: true });
    renameSync(tmpDir, finalDir);

    logger.info({ id }, 'pipeline completed (stub)');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error({ id, err }, 'pipeline failed');
    updateVideo(id, { status: 'failed', error: message, stage: null });
    // Limpa tmp se ficou pra trás.
    if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true, force: true });
  }
}

function writeVideoJson(dir: string, full: VideoFull): void {
  const path = join(dir, 'video.json');
  writeFileSync(path, JSON.stringify(full, null, 2), 'utf8');
}
