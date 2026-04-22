import { Router } from 'express';
import { rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  ProcessVideoRequest,
  type ProcessVideoResponse,
  type VideoStatusResponse,
} from '@vidlore/shared';
import { listVideos, findVideoById, getVideoFull, deleteVideo } from '../db/videoRepo.js';
import { listPendingVideos } from '../services/pendingVideos.js';
import { enqueueProcessing, retryVideo } from '../services/pipeline.js';
import { logger } from '../lib/logger.js';
import { env } from '../config/env.js';

export const videosRouter: Router = Router();

/** GET /api/videos — lista resumida (Biblioteca). */
videosRouter.get('/', (_req, res) => {
  res.json(listVideos());
});

/** GET /api/videos/pending — arquivos físicos ainda não indexados. */
videosRouter.get('/pending', (_req, res) => {
  res.json(listPendingVideos());
});

/**
 * GET /api/videos/:id/status — payload leve para polling.
 * Declarado antes de `/:id` pra Express não capturar 'status' como id.
 */
videosRouter.get('/:id/status', (req, res) => {
  const id = req.params.id;
  if (!id) {
    res.status(400).json({ error: 'missing_id' });
    return;
  }
  const v = findVideoById(id);
  if (!v) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  const body: VideoStatusResponse = {
    id: v.id,
    status: v.status,
    stage: v.stage,
    progress: v.progress,
    error: v.error,
  };
  res.json(body);
});

/** GET /api/videos/:id — detalhe completo (inclui chunks e transcripts). */
videosRouter.get('/:id', (req, res) => {
  const id = req.params.id;
  if (!id) {
    res.status(400).json({ error: 'missing_id' });
    return;
  }
  const full = getVideoFull(id);
  if (!full) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  res.json(full);
});

/** POST /api/videos/process — enfileira processamento de um vídeo pendente. */
videosRouter.post('/process', async (req, res) => {
  const parsed = ProcessVideoRequest.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'invalid_body', issues: parsed.error.flatten() });
    return;
  }

  try {
    const result = await enqueueProcessing(parsed.data.file_name);
    const body: ProcessVideoResponse = result;
    res.status(202).json(body);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn({ err, file_name: parsed.data.file_name }, 'enqueue failed');
    res.status(400).json({ error: 'enqueue_failed', message });
  }
});

/**
 * POST /api/videos/:id/retry — re-enfileira um vídeo com status=failed.
 * O pipeline é idempotente: stages já concluídas são puladas; só o que faltou
 * (ou o que falhou) roda de novo. Exige que o arquivo fonte ainda exista em
 * VIDEOS_DIR — se sumiu, retorna 400.
 */
videosRouter.post('/:id/retry', async (req, res) => {
  const id = req.params.id;
  if (!id) {
    res.status(400).json({ error: 'missing_id' });
    return;
  }
  const v = findVideoById(id);
  if (!v) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  try {
    const result = await retryVideo(id);
    const body: ProcessVideoResponse = result;
    res.status(202).json(body);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn({ err, id }, 'retry failed');
    res.status(400).json({ error: 'retry_failed', message });
  }
});

/** DELETE /api/videos/:id — remove do índice e apaga artefatos em disco. */
videosRouter.delete('/:id', (req, res) => {
  const id = req.params.id;
  if (!id) {
    res.status(400).json({ error: 'missing_id' });
    return;
  }
  const v = findVideoById(id);
  if (!v) {
    res.status(404).json({ error: 'not_found' });
    return;
  }

  deleteVideo(id);
  // Limpa artefatos físicos em storage/videos/processed/<id>/
  const processedDir = join(env.VIDEOS_DIR, 'processed', id);
  try {
    if (existsSync(processedDir)) rmSync(processedDir, { recursive: true, force: true });
  } catch (err) {
    logger.warn({ err, id }, 'failed to remove processed dir');
  }
  res.json({ ok: true });
});
