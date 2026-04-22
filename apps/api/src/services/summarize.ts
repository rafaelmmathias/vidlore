import { generateObject, generateText } from 'ai';
import { z } from 'zod';
import { StructuredSummary } from '@vidlore/shared';
import { chatModel } from '../lib/ai/chat.js';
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

  const { object: structured } = await generateObject({
    model: chatModel(),
    schema: SummarySchema,
    prompt: structuredPrompt,
    temperature: 0.2,
  });

  // Valida contra o schema shared (defensivo — detecta drift entre os dois).
  const parsed = StructuredSummary.parse(structured);

  return {
    summary: summary.trim(),
    structured: parsed,
  };
}
