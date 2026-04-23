import { encode } from 'gpt-tokenizer';
import type { TranscriptSegment } from './transcribe.js';

// faster-whisper-base produz segmentos de ~11 tokens / ~9s. Com alvo 60 tokens
// ficam ~5 segmentos por chunk (~45s) — granularidade certa pra pular no vídeo.
const CHUNK_TARGET_TOKENS = 60;
const CHUNK_MIN_TOKENS = 30;
const CHUNK_MAX_TOKENS = 120;

export interface SegmentChunk {
  start_ms: number;
  end_ms: number;
  text: string;
  /** Índices 0-based dos segmentos originais que compõem este chunk. */
  segmentIndices: number[];
}

/**
 * Agrupa segmentos do whisper em chunks de 30–120 tokens (alvo 60),
 * preservando os índices dos segmentos para permitir a aplicação de
 * traduções por segmento depois.
 */
export function chunkSegments(segments: TranscriptSegment[]): SegmentChunk[] {
  if (segments.length === 0) return [];

  const chunks: SegmentChunk[] = [];
  let bufTexts: string[] = [];
  let bufIndices: number[] = [];
  let bufStart = segments[0]!.start_s;
  let bufEnd = segments[0]!.end_s;
  let bufTokens = 0;

  const flush = () => {
    if (bufTexts.length === 0) return;
    chunks.push({
      start_ms: Math.round(bufStart * 1000),
      end_ms: Math.round(bufEnd * 1000),
      text: bufTexts.join(' ').trim(),
      segmentIndices: [...bufIndices],
    });
    bufTexts = [];
    bufIndices = [];
    bufTokens = 0;
  };

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    const segTokens = encode(seg.text).length;

    if (bufTexts.length === 0) {
      bufStart = seg.start_s;
    }

    if (segTokens > CHUNK_MAX_TOKENS) {
      flush();
      chunks.push({
        start_ms: Math.round(seg.start_s * 1000),
        end_ms: Math.round(seg.end_s * 1000),
        text: seg.text.trim(),
        segmentIndices: [i],
      });
      continue;
    }

    if (bufTokens + segTokens > CHUNK_TARGET_TOKENS && bufTokens >= CHUNK_MIN_TOKENS) {
      flush();
      bufStart = seg.start_s;
    }

    bufTexts.push(seg.text.trim());
    bufIndices.push(i);
    bufEnd = seg.end_s;
    bufTokens += segTokens;
  }

  flush();
  return chunks;
}

/**
 * Reconstrói o texto de cada chunk usando traduções por segmento.
 * Os timestamps são preservados do chunk original.
 */
export function applyTranslations(
  chunks: SegmentChunk[],
  translatedSegmentTexts: string[],
): SegmentChunk[] {
  return chunks.map((chunk) => ({
    ...chunk,
    text: chunk.segmentIndices
      .map((i) => translatedSegmentTexts[i] ?? '')
      .join(' ')
      .trim(),
  }));
}
