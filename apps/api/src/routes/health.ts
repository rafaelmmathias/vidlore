import { Router } from 'express';
import type { HealthResponse } from '@vidlore/shared';
import { env } from '../config/env.js';

export const healthRouter: Router = Router();

healthRouter.get('/', (_req, res) => {
  const response: HealthResponse = {
    ok: true,
    providers: {
      chat: { provider: env.AI_CHAT_PROVIDER, model: env.AI_CHAT_MODEL },
      embed: {
        provider: env.AI_EMBED_PROVIDER,
        model: env.AI_EMBED_MODEL,
        dim: env.AI_EMBED_DIM,
      },
      transcribe: { provider: env.AI_TRANSCRIBE_PROVIDER, model: env.AI_TRANSCRIBE_MODEL },
    },
  };
  res.json(response);
});
