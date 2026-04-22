import PQueue from 'p-queue';

/**
 * Fila de processamento de vídeos.
 * Concorrência 1: um vídeo por vez, pra não estourar o servidor local de LLM/STT.
 */
export const jobQueue = new PQueue({ concurrency: 1 });
