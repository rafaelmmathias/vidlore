import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Agent } from 'undici';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

/**
 * Dispatcher custom pro fetch do transcribe.
 *
 * Por que: o fetch global do Node usa o undici com `headersTimeout=300000`
 * (5 min) e `bodyTimeout=300000` por padrão. Whisper (especialmente large-v3
 * em CPU) passa facilmente desses 5 min SEM mandar nada — e o headersTimeout
 * mata a conexão antes de qualquer resposta, jogando `HeadersTimeoutError`.
 * Nosso `AbortSignal.timeout` não intercepta isso porque é timeout interno
 * do dispatcher, não do signal.
 *
 * Solução: Agent próprio com headers/body timeout alinhados ao
 * AI_TRANSCRIBE_TIMEOUT_S. `connect.timeout` continua curto pra detectar
 * serviço offline rápido.
 */
const transcribeDispatcher = new Agent({
  headersTimeout: env.AI_TRANSCRIBE_TIMEOUT_S * 1000,
  bodyTimeout: env.AI_TRANSCRIBE_TIMEOUT_S * 1000,
  connect: { timeout: 10_000 },
});

/** Um segmento retornado pelo whisper, com timestamps em segundos. */
export interface TranscriptSegment {
  id: number;
  start_s: number;
  end_s: number;
  text: string;
}

/** Resultado completo da transcrição. */
export interface TranscriptionResult {
  language: string; // ISO 639-1 (ex.: "pt", "en", "es")
  text: string; // transcrição completa (join de todos segmentos)
  segments: TranscriptSegment[];
  duration_s: number;
}

/**
 * Endpoint e API key por provider. Usa o mesmo contrato em openai e local:
 * POST /v1/audio/transcriptions (multipart/form-data).
 */
function resolveEndpoint(): { url: string; apiKey: string } {
  if (env.AI_TRANSCRIBE_PROVIDER === 'openai') {
    if (!env.OPENAI_API_KEY) {
      throw new Error('OPENAI_API_KEY is required for openai transcription provider');
    }
    return {
      url: 'https://api.openai.com/v1/audio/transcriptions',
      apiKey: env.OPENAI_API_KEY,
    };
  }
  // local: baseURL já inclui /v1
  return {
    url: `${env.LOCAL_TRANSCRIBE_BASE_URL.replace(/\/$/, '')}/audio/transcriptions`,
    apiKey: env.LOCAL_TRANSCRIBE_API_KEY,
  };
}

/**
 * Transcreve um arquivo de áudio via endpoint OpenAI-compatible com
 * `response_format=verbose_json`, que retorna segmentos com timestamps.
 *
 * Auto-detecta idioma (não passamos `language` no form).
 *
 * Idempotente: grava `transcript.json` no workDir. Se já existe e é válido,
 * carrega do disco sem chamar o serviço de novo.
 */
export async function transcribeAudio(
  audioPath: string,
  workDir: string,
): Promise<TranscriptionResult> {
  const cachePath = join(workDir, 'transcript.json');

  if (existsSync(cachePath)) {
    try {
      const raw = JSON.parse(readFileSync(cachePath, 'utf8')) as TranscriptionResult;
      if (raw && Array.isArray(raw.segments) && typeof raw.language === 'string') {
        logger.debug({ cachePath }, 'using cached transcript.json');
        return raw;
      }
    } catch {
      // cache corrupto — segue e re-transcreve.
    }
  }

  const { url, apiKey } = resolveEndpoint();

  const form = new FormData();
  // Node 20+: File/Blob a partir de stream não existe nativamente no FormData
  // padrão. Lemos o arquivo em memória (audios de vídeo costumam caber) e
  // encapsulamos num Blob. Se virar gargalo, trocar por stream multipart manual.
  const audioBuffer = readFileSync(audioPath);
  form.append('file', new Blob([audioBuffer], { type: 'audio/wav' }), 'audio.wav');
  form.append('model', env.AI_TRANSCRIBE_MODEL);
  form.append('response_format', 'verbose_json');
  form.append('temperature', '0');

  logger.info(
    {
      url,
      audioPath,
      audioSize: audioBuffer.byteLength,
      model: env.AI_TRANSCRIBE_MODEL,
      timeout_s: env.AI_TRANSCRIBE_TIMEOUT_S,
    },
    'transcribing audio (whisper não reporta progresso — aguardar resposta final)',
  );

  // Abort pra não pendurar o pipeline pra sempre se o whisper travar.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.AI_TRANSCRIBE_TIMEOUT_S * 1000);

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: controller.signal,
      // @ts-expect-error — opção do undici; tipagens do DOM fetch não conhecem.
      dispatcher: transcribeDispatcher,
    });
  } catch (err) {
    // Node `fetch` joga "fetch failed" seco — a causa real vive em err.cause.
    // Desempacota pra logar algo acionável (ECONNREFUSED, DNS, timeout, etc).
    const isAbort = err instanceof Error && err.name === 'AbortError';
    if (isAbort) {
      throw new Error(
        `transcribe timed out after ${env.AI_TRANSCRIBE_TIMEOUT_S}s. ` +
          `Modelo atual: ${env.AI_TRANSCRIBE_MODEL}. ` +
          `Se estiver em CPU, use Systran/faster-whisper-base ou -small (AI_TRANSCRIBE_MODEL).`,
      );
    }
    const cause = err instanceof Error && err.cause instanceof Error ? err.cause : null;
    const detail = cause ? `${cause.name}: ${cause.message}` : String(err);

    // HeadersTimeoutError / BodyTimeoutError do undici acontecem quando o
    // whisper demora demais pra começar a responder. Dá pra corrigir
    // aumentando AI_TRANSCRIBE_TIMEOUT_S ou trocando pra modelo menor.
    if (cause && (cause.name === 'HeadersTimeoutError' || cause.name === 'BodyTimeoutError')) {
      throw new Error(
        `transcribe: whisper não respondeu dentro de ${env.AI_TRANSCRIBE_TIMEOUT_S}s ` +
          `(${cause.name}). Modelo: ${env.AI_TRANSCRIBE_MODEL}. ` +
          `Em CPU, large-v3 é lento demais — troque pra Systran/faster-whisper-base ou -small ` +
          `via AI_TRANSCRIBE_MODEL, ou aumente AI_TRANSCRIBE_TIMEOUT_S.`,
      );
    }
    throw new Error(
      `transcribe fetch failed for ${url} — ${detail}. ` +
        `Verifique se o serviço de transcrição está rodando e acessível ` +
        `(LOCAL_TRANSCRIBE_BASE_URL=${env.LOCAL_TRANSCRIBE_BASE_URL}).`,
    );
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`transcription failed (${res.status}): ${body.slice(0, 500)}`);
  }

  const raw = (await res.json()) as {
    language?: string;
    text?: string;
    duration?: number;
    segments?: Array<{ id: number; start: number; end: number; text: string }>;
  };

  const segments: TranscriptSegment[] = (raw.segments ?? []).map((s) => ({
    id: s.id,
    start_s: s.start,
    end_s: s.end,
    text: s.text.trim(),
  }));

  const result: TranscriptionResult = {
    language: raw.language ?? 'unknown',
    text: (raw.text ?? segments.map((s) => s.text).join(' ')).trim(),
    segments,
    duration_s: raw.duration ?? (segments.at(-1)?.end_s ?? 0),
  };

  // Touch-then-write pra cache de idempotência.
  writeFileSync(cachePath, JSON.stringify(result, null, 2), 'utf8');
  logger.info(
    { language: result.language, segments: result.segments.length, duration_s: result.duration_s },
    'transcription completed',
  );

  return result;
}
