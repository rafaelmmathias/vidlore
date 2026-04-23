import { generateObject, generateText } from 'ai';
import { z } from 'zod';
import { StructuredSummary } from '@vidlore/shared';
import { chatModel } from '../lib/ai/chat.js';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

/** Schema interno pro generateObject. Mantém igual ao StructuredSummary shared. */
const SummarySchema = z.object({
  topics: z.array(z.string()).describe('3–8 main topics discussed (short phrases).'),
  key_insights: z.array(z.string()).describe('3–8 non-obvious insights or takeaways.'),
  decisions: z.array(z.string()).describe('Concrete decisions made, if any. Empty array if none.'),
  action_items: z
    .array(z.string())
    .describe('Next steps or action items explicitly mentioned. Empty array if none.'),
});

export interface LocalizedSummaries {
  summary: string;
  structured: z.infer<typeof SummarySchema>;
}

/**
 * Gera resumo curto + resumo estruturado pra um transcript em um idioma.
 *
 * Usa 2 chamadas sequenciais porque misturar narrativa livre + JSON em uma
 * mesma chamada costuma degradar ambos. Em providers rápidos isso não pesa.
 */
export async function summarizeTranscript(
  transcript: string,
  lang: 'pt-BR' | 'en-US',
): Promise<LocalizedSummaries> {
  if (!transcript.trim()) {
    return {
      summary: '',
      structured: { topics: [], key_insights: [], decisions: [], action_items: [] },
    };
  }

  const langLabel = lang === 'pt-BR' ? 'Brazilian Portuguese (pt-BR)' : 'American English (en-US)';
  logger.info({ lang }, 'summarizing transcript');

  const summaryPrompt = [
    `Write a concise summary of the following transcript in ${langLabel}.`,
    'Requirements:',
    '- 5 to 10 sentences total.',
    '- Cover the main topics, conclusions, and any concrete decisions or actions.',
    '- Output ONLY the summary prose — no titles, no preambles, no bullet points.',
    '',
    '--- TRANSCRIPT ---',
    transcript,
    '--- END ---',
  ].join('\n');

  const { text: summary } = await generateText({
    model: chatModel(),
    prompt: summaryPrompt,
    temperature: 0.3,
  });

  const structuredPrompt = [
    `Analyze the following transcript and extract a structured summary in ${langLabel}.`,
    'All fields must be written in the target language. Prefer short, scannable phrases over full sentences.',
    'If a category has no real entries, return an empty array — do not invent filler.',
    '',
    '--- TRANSCRIPT ---',
    transcript,
    '--- END ---',
  ].join('\n');

  const structured = await extractStructured(structuredPrompt);

  // Valida contra o schema shared (defensivo — detecta drift entre os dois).
  const parsed = StructuredSummary.parse(structured);

  return {
    summary: summary.trim(),
    structured: parsed,
  };
}

/**
 * Extrai o resumo estruturado com fallback em duas camadas.
 *
 * 1. `generateObject` em modo JSON — instrui o modelo a emitir JSON direto em
 *    vez de function/tool call. O default do AI SDK é `tool`, que funciona em
 *    OpenAI/Anthropic mas falha frequentemente em modelos locais pequenos
 *    (llama3.1:8b via ollama dispara `NoObjectGeneratedError: the tool was
 *    not called`).
 * 2. Fallback `generateText` + parse manual. Se até o JSON mode falhar (modelo
 *    não suporta `response_format`, ou retornou lixo), pede JSON puro na
 *    resposta, extrai o primeiro objeto da string e valida com Zod. Se até
 *    isso falhar, devolve um resumo vazio em vez de matar o pipeline — o
 *    resumo em prosa já foi gerado, não faz sentido perder tudo por causa
 *    do estruturado.
 */
async function extractStructured(
  prompt: string,
): Promise<z.infer<typeof SummarySchema>> {
  const empty = { topics: [], key_insights: [], decisions: [], action_items: [] };

  try {
    const { object } = await generateObject({
      model: chatModel(),
      schema: SummarySchema,
      prompt,
      temperature: 0.2,
      // Em provider local força `json` (texto → JSON parseado pelo SDK).
      // Em OpenAI/Anthropic mantém o default `auto` (tool calling), que é
      // o caminho mais confiável nesses providers.
      mode: env.AI_CHAT_PROVIDER === 'local' ? 'json' : 'auto',
    });
    return object;
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'generateObject falhou, tentando fallback via generateText',
    );
  }

  try {
    const jsonPrompt = [
      prompt,
      '',
      'Respond with ONLY a JSON object (no markdown, no preamble) matching exactly this shape:',
      '{"topics": string[], "key_insights": string[], "decisions": string[], "action_items": string[]}',
    ].join('\n');

    const { text } = await generateText({
      model: chatModel(),
      prompt: jsonPrompt,
      temperature: 0.2,
    });

    const jsonStr = extractFirstJsonObject(text);
    if (!jsonStr) {
      logger.warn({ preview: text.slice(0, 200) }, 'fallback: nenhum JSON encontrado na resposta');
      return empty;
    }
    const parsed = SummarySchema.safeParse(JSON.parse(jsonStr));
    if (!parsed.success) {
      logger.warn(
        { issues: parsed.error.flatten() },
        'fallback: JSON não bateu com schema; devolvendo vazio',
      );
      return empty;
    }
    return parsed.data;
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'fallback também falhou; devolvendo resumo estruturado vazio',
    );
    return empty;
  }
}

/**
 * Extrai a primeira substring `{...}` balanceada de um texto, ignorando chaves
 * dentro de strings. Modelos locais frequentemente embrulham o JSON em
 * preâmbulo/markdown — isso lida com esses casos sem regex frágil.
 */
function extractFirstJsonObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}
