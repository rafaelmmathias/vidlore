import { z } from 'zod';

/**
 * Providers de IA suportados.
 * - `local`: API OpenAI-compatible rodando em máquina local (Ollama, LM Studio, faster-whisper-server, etc)
 * - `openai`: API oficial da OpenAI
 */
export const AIProvider = z.enum(['local', 'openai']);
export type AIProvider = z.infer<typeof AIProvider>;

/** Providers válidos para transcrição (STT). */
export const TranscribeProvider = z.enum(['local', 'openai']);
export type TranscribeProvider = z.infer<typeof TranscribeProvider>;

/** Providers válidos para embeddings. */
export const EmbedProvider = z.enum(['local', 'openai']);
export type EmbedProvider = z.infer<typeof EmbedProvider>;

/** Providers válidos para chat / geração estruturada. */
export const ChatProvider = z.enum(['local', 'openai']);
export type ChatProvider = z.infer<typeof ChatProvider>;

/** Snapshot da configuração ativa (exposto em /api/health). */
export const ProvidersInfo = z.object({
  chat: z.object({ provider: ChatProvider, model: z.string() }),
  embed: z.object({ provider: EmbedProvider, model: z.string(), dim: z.number().int().positive() }),
  transcribe: z.object({ provider: TranscribeProvider, model: z.string() }),
});
export type ProvidersInfo = z.infer<typeof ProvidersInfo>;

export const HealthResponse = z.object({
  ok: z.literal(true),
  providers: ProvidersInfo,
});
export type HealthResponse = z.infer<typeof HealthResponse>;
