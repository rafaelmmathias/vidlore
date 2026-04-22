import { createOpenAI, type OpenAIProvider } from '@ai-sdk/openai';
import {
  createOpenAICompatible,
  type OpenAICompatibleProvider,
} from '@ai-sdk/openai-compatible';
import type {
  EmbeddingModelV1,
  LanguageModelV1,
  TranscriptionModelV1,
} from '@ai-sdk/provider';
import { env } from '../../config/env.js';

/**
 * Factories de provider.
 *
 * Cada capacidade (chat, embed, transcribe) tem sua própria factory
 * com instância independente — permite, por exemplo, rodar chat no OpenAI
 * e embeddings num servidor local sem vazar config de um pro outro.
 *
 * Pra adicionar um novo provider:
 *   1. adicione no enum AIProvider em packages/shared
 *   2. acrescente um case nos switches abaixo
 *
 * Os wrappers finos em chat.ts / embed.ts / transcribe.ts recebem essas
 * instâncias — os services nunca falam direto com os SDKs.
 */

// ─────────────────────────────────────────────────────────────
// Clients singletons (lazy)
// ─────────────────────────────────────────────────────────────

let openaiChat: OpenAIProvider | null = null;
let openaiEmbed: OpenAIProvider | null = null;
let openaiTranscribe: OpenAIProvider | null = null;
let localChat: OpenAICompatibleProvider | null = null;
let localEmbed: OpenAICompatibleProvider | null = null;
let localTranscribe: OpenAICompatibleProvider | null = null;

function openaiClient(): OpenAIProvider {
  if (!env.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY is not set');
  }
  return createOpenAI({ apiKey: env.OPENAI_API_KEY });
}

function getOpenAIChat(): OpenAIProvider {
  return (openaiChat ??= openaiClient());
}

function getOpenAIEmbed(): OpenAIProvider {
  return (openaiEmbed ??= openaiClient());
}

function getOpenAITranscribe(): OpenAIProvider {
  return (openaiTranscribe ??= openaiClient());
}

function getLocalChat(): OpenAICompatibleProvider {
  return (localChat ??= createOpenAICompatible({
    name: 'local-chat',
    baseURL: env.LOCAL_CHAT_BASE_URL,
    apiKey: env.LOCAL_CHAT_API_KEY,
  }));
}

function getLocalEmbed(): OpenAICompatibleProvider {
  return (localEmbed ??= createOpenAICompatible({
    name: 'local-embed',
    baseURL: env.LOCAL_EMBED_BASE_URL,
    apiKey: env.LOCAL_EMBED_API_KEY,
  }));
}

function getLocalTranscribe(): OpenAICompatibleProvider {
  return (localTranscribe ??= createOpenAICompatible({
    name: 'local-transcribe',
    baseURL: env.LOCAL_TRANSCRIBE_BASE_URL,
    apiKey: env.LOCAL_TRANSCRIBE_API_KEY,
  }));
}

// ─────────────────────────────────────────────────────────────
// Modelos expostos pros services
// ─────────────────────────────────────────────────────────────

/** Modelo de chat/estruturado (generateText, generateObject). */
export function chatModel(): LanguageModelV1 {
  switch (env.AI_CHAT_PROVIDER) {
    case 'openai':
      return getOpenAIChat()(env.AI_CHAT_MODEL);
    case 'local':
      return getLocalChat()(env.AI_CHAT_MODEL);
  }
}

/** Modelo de embedding (embedMany, embed). */
export function embedModel(): EmbeddingModelV1<string> {
  switch (env.AI_EMBED_PROVIDER) {
    case 'openai':
      return getOpenAIEmbed().textEmbeddingModel(env.AI_EMBED_MODEL);
    case 'local':
      return getLocalEmbed().textEmbeddingModel(env.AI_EMBED_MODEL);
  }
}

/**
 * Modelo de transcrição (experimental_transcribe).
 *
 * Observação: @ai-sdk/openai expõe `transcription()`.
 * Pra providers locais OpenAI-compatible, o helper `transcriptionModel()`
 * do pacote openai-compatible pode não estar disponível em todas as versões.
 * Se não estiver, a Fase 2 pode implementar uma chamada HTTP direta
 * ao endpoint `/v1/audio/transcriptions` mantendo este mesmo contrato.
 */
export function transcribeModelInstance(): TranscriptionModelV1 {
  switch (env.AI_TRANSCRIBE_PROVIDER) {
    case 'openai':
      return getOpenAITranscribe().transcription(env.AI_TRANSCRIBE_MODEL);
    case 'local': {
      const local = getLocalTranscribe() as unknown as {
        transcriptionModel?: (id: string) => TranscriptionModelV1;
      };
      if (typeof local.transcriptionModel !== 'function') {
        throw new Error(
          'Local transcription via openai-compatible SDK is not supported by this SDK version. ' +
            'Implement a raw HTTP client in services/transcribe.ts (Phase 2).',
        );
      }
      return local.transcriptionModel(env.AI_TRANSCRIBE_MODEL);
    }
  }
}
