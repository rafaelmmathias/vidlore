import { Router } from 'express';
import { createReadStream, rmSync, existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import {
  ProcessVideoRequest,
  type ProcessVideoResponse,
  type VideoStatusResponse,
} from '@vidlore/shared';
import { listVideos, findVideoById, getVideoFull, deleteVideo } from '../db/videoRepo.js';
import { listPendingVideos } from '../services/pendingVideos.js';
import { enqueueProcessing, requestCancel, retryVideo } from '../services/pipeline.js';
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

/**
 * GET /api/videos/:id/stream — serve o arquivo de vídeo com suporte a Range.
 * Declarado antes de `/:id` pra Express não capturar 'stream' como id.
 * O player HTML precisa de Range pra fazer seek sem baixar o arquivo todo.
 */
videosRouter.get('/:id/stream', (req, res) => {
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

  // O arquivo de vídeo mora em processed/<id>/<file_name> depois do pipeline.
  // Fallback pra VIDEOS_DIR root se ainda não foi processado (ou rollback).
  const candidates = [
    join(env.VIDEOS_DIR, 'processed', id, v.file_name),
    join(env.VIDEOS_DIR, v.file_name),
  ];
  const filePath = candidates.find((p) => existsSync(p));
  if (!filePath) {
    res.status(404).json({ error: 'video_file_missing', tried: candidates });
    return;
  }

  const stat = statSync(filePath);
  const total = stat.size;
  const contentType = mimeFromExt(extname(v.file_name));

  const range = req.headers.range;
  if (!range) {
    // Browser raramente cai aqui em tag <video>; setamos headers certinhos
    // caso algum cliente peça o arquivo inteiro.
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': total,
      'Accept-Ranges': 'bytes',
    });
    createReadStream(filePath).pipe(res);
    return;
  }

  // Parse "bytes=START-END" ou "bytes=START-" (END ausente = até o fim).
  const match = /^bytes=(\d+)-(\d*)$/.exec(range);
  if (!match) {
    res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
    return;
  }
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : total - 1;
  if (start >= total || end >= total || start > end) {
    res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
    return;
  }
  const chunkSize = end - start + 1;
  res.writeHead(206, {
    'Content-Type': contentType,
    'Content-Length': chunkSize,
    'Content-Range': `bytes ${start}-${end}/${total}`,
    'Accept-Ranges': 'bytes',
  });
  createReadStream(filePath, { start, end }).pipe(res);
});

function mimeFromExt(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.mp4':
    case '.m4v':
      return 'video/mp4';
    case '.mov':
      return 'video/quicktime';
    case '.mkv':
      return 'video/x-matroska';
    case '.webm':
      return 'video/webm';
    case '.avi':
      return 'video/x-msvideo';
    default:
      return 'application/octet-stream';
  }
}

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

/**
 * POST /api/videos/:id/cancel — pede cancelamento de um vídeo em andamento.
 * O pipeline checa a flag entre stages, aborta e marca como failed com
 * mensagem "Processamento cancelado pelo usuário". Se o vídeo não estiver
 * em queued/processing, retorna 409.
 */
videosRouter.post('/:id/cancel', (req, res) => {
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
  if (v.status !== 'queued' && v.status !== 'processing') {
    res.status(409).json({ error: 'not_cancellable', status: v.status });
    return;
  }
  requestCancel(id);
  logger.info({ id }, 'cancel requested');
  res.status(202).json({ id, status: v.status });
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

  // Se o vídeo ainda está rodando, sinaliza cancelamento pro pipeline parar
  // cedo — senão ele continua consumindo CPU/LLM pra uma row que não existe
  // mais. A flag é no-op se o pipeline já terminou.
  if (v.status === 'queued' || v.status === 'processing') {
    requestCancel(id);
  }
  deleteVideo(id);
  // Limpa artefatos físicos em storage/videos/processed/<id>/ E o workdir
  // .tmp/ que o pipeline cria durante processing. Sem limpar o .tmp dá pra
  // ficar órfão quando o user deleta um vídeo que falhou antes do rename
  // final ou que ainda estava em execução.
  const processedDir = join(env.VIDEOS_DIR, 'processed', id);
  const tmpDir = `${processedDir}.tmp`;
  for (const dir of [processedDir, tmpDir]) {
    try {
      if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
    } catch (err) {
      logger.warn({ err, id, dir }, 'failed to remove processed dir');
    }
  }
  res.json({ ok: true });
});
