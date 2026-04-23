import { generateText } from 'ai';
import { chatModel } from '../lib/ai/chat.js';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import type { TranscriptSegment } from './transcribe.js';

export type TargetLang = 'pt-BR' | 'en-US';

const BATCH_SIZE = 150;

/**
 * Traduz cada segmento individualmente numa única chamada ao LLM, usando
 * formato numerado. Retorna um array alinhado com o array de entrada.
 *
 * Se o idioma já for o alvo, retorna os textos originais sem chamar o modelo.
 * Para vídeos com muitos segmentos, divide em batches de BATCH_SIZE.
 */
export async function translateSegments(
  segments: TranscriptSegment[],
  target: TargetLang,
  sourceLang: string | null,
): Promise<string[]> {
  if (segments.length === 0) return [];

  if (isSameLanguage(sourceLang, target)) {
    logger.debug({ target, sourceLang }, 'translate: source == target, skipping');
    return segments.map((s) => s.text);
  }

  const targetLabel =
    target === 'pt-BR' ? 'Brazilian Portuguese (pt-BR)' : 'American English (en-US)';

  if (segments.length <= BATCH_SIZE) {
    return translateBatch(segments, targetLabel);
  }

  // Batching pra vídeos longos
  const results: string[] = [];
  for (let i = 0; i < segments.length; i += BATCH_SIZE) {
    const batch = segments.slice(i, i + BATCH_SIZE);
    const translated = await translateBatch(batch, targetLabel);
    results.push(...translated);
    logger.debug(
      { batch: Math.floor(i / BATCH_SIZE) + 1, total: Math.ceil(segments.length / BATCH_SIZE) },
      'translate batch done',
    );
  }
  return results;
}

async function translateBatch(segments: TranscriptSegment[], targetLabel: string): Promise<string[]> {
  const numbered = segments.map((s, i) => `${i + 1}. ${s.text}`).join('\n');

  const prompt = [
    `Translate each numbered subtitle line into ${targetLabel}.`,
    'Rules:',
    '- Output ONLY the numbered translated lines, one per line.',
    '- Preserve the exact line numbers.',
    '- Do NOT merge lines, split lines, add commentary, or skip lines.',
    '- Keep proper nouns and technical terms as-is when appropriate.',
    '',
    numbered,
  ].join('\n');

  let translated: string;
  try {
    const result = await generateText({ model: chatModel(), prompt, temperature: 0.1 });
    translated = result.text.trim();
  } catch (err) {
    throw wrapAiError(err, 'translate', env.AI_CHAT_PROVIDER, env.LOCAL_CHAT_BASE_URL);
  }

  // Parse numerado de volta; fallback = texto original se a linha não vier
  const out = segments.map((s) => s.text);
  for (const line of translated.split('\n')) {
    const match = line.match(/^(\d+)\.\s+(.+)$/);
    if (match) {
      const idx = parseInt(match[1]!, 10) - 1;
      if (idx >= 0 && idx < segments.length && match[2]) {
        out[idx] = match[2].trim();
      }
    }
  }
  return out;
}

function wrapAiError(err: unknown, stage: string, provider: string, localUrl: string): Error {
  const cause = err instanceof Error && err.cause instanceof Error ? err.cause : null;
  const base = err instanceof Error ? err.message : String(err);
  const detail = cause ? ` (${cause.name}: ${cause.message})` : '';
  const hint =
    provider === 'local'
      ? ` — verifique se o serviço local está rodando em ${localUrl}.`
      : ' — verifique a chave/conectividade do provider.';
  return new Error(`${stage} failed: ${base}${detail}${hint}`);
}

function isSameLanguage(source: string | null, target: TargetLang): boolean {
  if (!source) return false;
  const s = source.toLowerCase();
  if (target === 'pt-BR') return s === 'pt' || s.startsWith('pt-') || s === 'portuguese';
  return s === 'en' || s.startsWith('en-') || s === 'english';
}
