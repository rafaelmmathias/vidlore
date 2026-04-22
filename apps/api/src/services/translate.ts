import { generateText } from 'ai';
import { chatModel } from '../lib/ai/chat.js';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

/** Idiomas-alvo suportados pelo pipeline. */
export type TargetLang = 'pt-BR' | 'en-US';

/**
 * Traduz um texto longo para o idioma-alvo via LLM.
 *
 * Heurísticas:
 *  - Se o `sourceLang` já for do alvo (ex.: source=pt, target=pt-BR), retorna o
 *    texto original sem chamar o modelo.
 *  - Prompt é forçado a retornar APENAS o texto traduzido, sem preâmbulos ou
 *    comentários.
 *
 * Em vídeos longos (> ~8k tokens) o ideal é chunkar antes, mas a fase 2 mantém
 * simples: manda o texto inteiro. Se o modelo truncar, tratamos na fase 4.
 */
export async function translateText(
  text: string,
  target: TargetLang,
  sourceLang: string | null,
): Promise<string> {
  if (!text.trim()) return '';

  if (isSameLanguage(sourceLang, target)) {
    logger.debug({ target, sourceLang }, 'translate: source == target, skipping');
    return text;
  }

  const targetLabel = target === 'pt-BR' ? 'Brazilian Portuguese (pt-BR)' : 'American English (en-US)';

  const prompt = [
    `Translate the following transcript into ${targetLabel}.`,
    'Rules:',
    '- Preserve meaning, tone, and paragraph breaks.',
    '- Do NOT add commentary, preambles, or explanations.',
    '- Output ONLY the translated text, nothing else.',
    '- Keep proper nouns and technical terms as-is when appropriate.',
    '',
    '--- TRANSCRIPT START ---',
    text,
    '--- TRANSCRIPT END ---',
  ].join('\n');

  try {
    const { text: translated } = await generateText({
      model: chatModel(),
      prompt,
      temperature: 0.2,
    });
    return translated.trim();
  } catch (err) {
    throw wrapAiError(err, 'translate', env.AI_CHAT_PROVIDER, env.LOCAL_CHAT_BASE_URL);
  }
}

function wrapAiError(
  err: unknown,
  stage: string,
  provider: string,
  localUrl: string,
): Error {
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
  // en-US
  return s === 'en' || s.startsWith('en-') || s === 'english';
}
