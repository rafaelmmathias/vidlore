/**
 * Wrapper de transcrição.
 *
 * Fase 2: usar `experimental_transcribe({ model: transcribeModelInstance(), audio })`.
 * Se o provider local não suportar, cair pra um fetch direto ao endpoint
 * `/v1/audio/transcriptions` (OpenAI-compatible) mantendo esta mesma API.
 */
import { transcribeModelInstance as _transcribeModelInstance } from './providers.js';

export function transcribeModelInstance() {
  return _transcribeModelInstance();
}
