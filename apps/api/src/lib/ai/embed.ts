/**
 * Wrapper de embeddings.
 *
 * Fase 2: usar `embedMany({ model: embedModel(), values })` do pacote `ai`.
 * Mantém o `AI_EMBED_DIM` do env sincronizado com a virtual table `chunk_vec`.
 */
import { embedModel as _embedModel } from './providers.js';

export function embedModel() {
  return _embedModel();
}
