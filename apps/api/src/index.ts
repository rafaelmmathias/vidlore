import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { getDb, closeDb } from './db/index.js';
import { failStuckVideos } from './db/videoRepo.js';
import { healthRouter } from './routes/health.js';
import { videosRouter } from './routes/videos.js';
import { searchRouter } from './routes/search.js';

// Inicializa DB e roda migrations antes de subir o server.
getDb();

// Zombie cleanup: qualquer vídeo em queued/processing herdado de um run anterior
// não tem nenhuma task rodando — a fila é in-memory. Marca como failed com
// mensagem clara pra o user conseguir dar retry (pipeline é idempotente).
const stuck = failStuckVideos(
  'API reiniciou durante o processamento. Clique em "Tentar de novo" pra retomar de onde parou.',
);
if (stuck > 0) {
  logger.warn({ count: stuck }, 'marked stuck videos as failed on boot');
}

const app = express();

app.use(express.json({ limit: '1mb' }));
app.use(
  cors({
    origin: env.CORS_ORIGINS_LIST.length > 0 ? env.CORS_ORIGINS_LIST : true,
    credentials: true,
  }),
);

// Request log leve.
app.use((req, _res, next) => {
  logger.debug({ method: req.method, url: req.url }, 'request');
  next();
});

app.use('/api/health', healthRouter);
app.use('/api/videos', videosRouter);
app.use('/api/search', searchRouter);

// 404 padrão.
app.use((req, res) => {
  res.status(404).json({ error: 'not_found', path: req.path });
});

// Handler de erros central.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  logger.error({ err }, 'unhandled error');
  res.status(500).json({ error: 'internal_error', message: err.message });
});

const server = app.listen(env.PORT, env.HOST, () => {
  logger.info(
    {
      host: env.HOST,
      port: env.PORT,
      storage: env.STORAGE_DIR,
      providers: {
        chat: `${env.AI_CHAT_PROVIDER}:${env.AI_CHAT_MODEL}`,
        embed: `${env.AI_EMBED_PROVIDER}:${env.AI_EMBED_MODEL}`,
        transcribe: `${env.AI_TRANSCRIBE_PROVIDER}:${env.AI_TRANSCRIBE_MODEL}`,
      },
    },
    'api listening',
  );
});

function shutdown(signal: string): void {
  logger.info({ signal }, 'shutting down');
  server.close(() => {
    closeDb();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
