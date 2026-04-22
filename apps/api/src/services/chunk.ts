import { encode } from 'gpt-tokenizer';
import type { TranscriptSegment } from './transcribe.js';

/** Alvo de tamanho dos chunks. Valores foram pesados pra embeddings mid-size. */
const CHUNK_TARGET_TOKENS = 350;
const CHUNK_MIN_TOKENS = 200;
const CHUNK_MAX_TOKENS = 500;

export interface SegmentChunk {
  start_ms: number;
  end_ms: number;
  text: string;
}

/**
 * Agrupa segmentos do whisper em chunks de 200–500 tokens (alvo 350),
 * preservando start/end em ms do primeiro e último segmento do grupo.
 *
 * Critério:
 *  - Acumula segmentos até passar de CHUNK_TARGET_TOKENS.
 *  - Se um único segmento já ultrapassa CHUNK_MAX_TOKENS, ele vira um chunk
 *    sozinho (whisper raramente devolve segmentos tão grandes, mas vale o
 *    guard).
 *  - Chunks curtos sobrando no final são mantidos mesmo abaixo do mínimo
 *    (melhor indexar algo do que perder o fim do vídeo).
 */
export function chunkSegments(segments: TranscriptSegment[]): SegmentChunk[] {
  if (segments.length === 0) return [];

  const chunks: SegmentChunk[] = [];
  let bufTexts: string[] = [];
  let bufStart = segments[0]!.start_s;
  let bufEnd = segments[0]!.end_s;
  let bufTokens = 0;

  const flush = () => {
    if (bufTexts.length === 0) return;
    chunks.push({
      start_ms: Math.round(bufStart * 1000),
      end_ms: Math.round(bufEnd * 1000),
      text: bufTexts.join(' ').trim(),
    });
    bufTexts = [];
    bufTokens = 0;
  };

  for (const seg of segments) {
    const segTokens = encode(seg.text).length;

    if (bufTexts.length === 0) {
      bufStart = seg.start_s;
    }

    // Segmento gigante sozinho (edge case): fecha o buffer atual (se houver)
    // e mete o segmento como seu próprio chunk.
    if (segTokens > CHUNK_MAX_TOKENS) {
      flush();
      chunks.push({
        start_ms: Math.round(seg.start_s * 1000),
        end_ms: Math.round(seg.end_s * 1000),
        text: seg.text.trim(),
      });
      continue;
    }

    // Se somar o próximo faria estourar o alvo E já temos o mínimo, flusha.
    if (bufTokens + segTokens > CHUNK_TARGET_TOKENS && bufTokens >= CHUNK_MIN_TOKENS) {
      flush();
      bufStart = seg.start_s;
    }

    bufTexts.push(seg.text.trim());
    bufEnd = seg.end_s;
    bufTokens += segTokens;
  }

  flush();
  return chunks;
}

/**
 * Gera chunks a partir de um TEXTO TRADUZIDO (sem segmentos próprios),
 * distribuindo timestamps proporcionalmente aos chunks do idioma original.
 *
 * Isso permite que a busca retorne timestamps válidos mesmo buscando em pt-BR
 * ou en-US quando o whisper rodou em outro idioma.
 *
 * Estratégia simples: alinha pela proporção de sentenças — divide o texto
 * traduzido em N partes semelhantes (N = número de chunks originais) e atribui
 * os mesmos start/end_ms. Aproximação suficiente pra "pular pro trecho".
 */
export function projectChunks(
  translatedText: string,
  referenceChunks: SegmentChunk[],
): SegmentChunk[] {
  if (!translatedText.trim() || referenceChunks.length === 0) return [];

  // Divisão por sentença (pt/en básico). Não precisa ser perfeito.
  const sentences = translatedText
    .split(/(?<=[.!?])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length === 0) return [];

  const n = referenceChunks.length;
  const perChunk = Math.max(1, Math.ceil(sentences.length / n));

  const out: SegmentChunk[] = [];
  for (let i = 0; i < n; i++) {
    const slice = sentences.slice(i * perChunk, (i + 1) * perChunk);
    if (slice.length === 0) continue;
    const ref = referenceChunks[i]!;
    out.push({
      start_ms: ref.start_ms,
      end_ms: ref.end_ms,
      text: slice.join(' '),
    });
  }
  return out;
}
