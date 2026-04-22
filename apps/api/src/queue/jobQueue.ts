import PQueue from 'p-queue';

/**
 * Fila de processamento de vídeos.
 * Concorrência 1: um vídeo por vez, pra não estourar o servidor local de LLM/STT.
 *
 * A annotation explícita `: PQueue` evita que o tsc infira um tipo que
 * referencia um módulo interno (p-queue/dist/priority-queue.js), o que
 * dispara TS2742 em builds composite.
 */
export const jobQueue: PQueue = new PQueue({ concurrency: 1 });
