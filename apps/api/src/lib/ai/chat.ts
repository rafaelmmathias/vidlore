/**
 * Wrapper de chat/geração estruturada.
 *
 * Fase 2: usar `generateText` / `generateObject` do pacote `ai` aqui,
 * passando o modelo devolvido por `chatModel()`. Os services (translate,
 * summarize, etc) chamam apenas estas funções — nunca o SDK direto.
 */
import { chatModel as _chatModel } from './providers.js';

export function chatModel() {
  return _chatModel();
}
