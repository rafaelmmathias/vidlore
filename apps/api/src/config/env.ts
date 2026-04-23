import 'dotenv/config';
import { z } from 'zod';
import { resolve, isAbsolute } from 'node:path';
import { AIProvider } from '@vidlore/shared';

/**
 * Schema de variáveis de ambiente.
 * - Validação única no boot (se faltar algo, a API não sobe).
 * - Caminhos de storage são resolvidos pra absolutos baseados no cwd da API.
 */
const rawEnvSchema = z.object({
  // HTTP
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().default(3001),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),

  // Pipeline
  PIPELINE_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(1),

  // Storage
  STORAGE_DIR: z.string().default('./storage'),
  VIDEOS_DIR: z.string().default('./storage/videos'),
  DB_PATH: z.string().default('./storage/data/index.db'),

  // Logging
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

  // AI
  AI_CHAT_PROVIDER: AIProvider.default('local'),
  AI_CHAT_MODEL: z.string().default('llama3.1:8b'),

  AI_EMBED_PROVIDER: AIProvider.default('local'),
  AI_EMBED_MODEL: z.string().default('nomic-embed-text'),
  AI_EMBED_DIM: z.coerce.number().int().positive().default(768),

  AI_TRANSCRIBE_PROVIDER: AIProvider.default('local'),
  AI_TRANSCRIBE_MODEL: z.string().default('Systran/faster-whisper-base'),
  // Timeout da chamada de transcribe (segundos). Cobre áudios longos + modelos
  // grandes em CPU. Default 1h.
  AI_TRANSCRIBE_TIMEOUT_S: z.coerce.number().int().positive().default(3600),

  // Local endpoints
  LOCAL_CHAT_BASE_URL: z.string().url().default('http://localhost:11434/v1'),
  LOCAL_CHAT_API_KEY: z.string().default('ollama'),
  LOCAL_EMBED_BASE_URL: z.string().url().default('http://localhost:11434/v1'),
  LOCAL_EMBED_API_KEY: z.string().default('ollama'),
  LOCAL_TRANSCRIBE_BASE_URL: z.string().url().default('http://localhost:8000/v1'),
  LOCAL_TRANSCRIBE_API_KEY: z.string().default('dummy'),

  // OpenAI
  OPENAI_API_KEY: z.string().optional(),
});

export type RawEnv = z.infer<typeof rawEnvSchema>;

/**
 * Garante que, se algum provider estiver setado para 'openai',
 * exista uma OPENAI_API_KEY. Falha cedo no boot.
 */
function validateProviderCredentials(env: RawEnv): void {
  const providers = [env.AI_CHAT_PROVIDER, env.AI_EMBED_PROVIDER, env.AI_TRANSCRIBE_PROVIDER];
  if (providers.includes('openai') && !env.OPENAI_API_KEY) {
    throw new Error(
      'OPENAI_API_KEY is required when any AI_*_PROVIDER is set to "openai". ' +
        'Set the key or switch providers to "local".',
    );
  }
}

/** Resolve um path relativo ao cwd, ou retorna absoluto inalterado. */
function resolvePath(p: string): string {
  return isAbsolute(p) ? p : resolve(process.cwd(), p);
}

function buildEnv() {
  const parsed = rawEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error('❌ Invalid environment variables:');
    console.error(parsed.error.flatten().fieldErrors);
    process.exit(1);
  }

  validateProviderCredentials(parsed.data);

  const corsOrigins = parsed.data.CORS_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    ...parsed.data,
    STORAGE_DIR: resolvePath(parsed.data.STORAGE_DIR),
    VIDEOS_DIR: resolvePath(parsed.data.VIDEOS_DIR),
    DB_PATH: resolvePath(parsed.data.DB_PATH),
    CORS_ORIGINS_LIST: corsOrigins,
  } as const;
}

export const env = buildEnv();
export type Env = typeof env;
