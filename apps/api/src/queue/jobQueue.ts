import PQueue from 'p-queue';
import { env } from '../config/env.js';

/**
 * Fila de processamento de vídeos.
 * Concorrência configurável via PIPELINE_CONCURRENCY (default 1).
 * Aumentar pra 2-4 em máquinas com RAM suficiente; modelos locais de LLM/STT
 * são o gargalo real — mais workers não ajuda se o serviço de IA for serial.
 */
export const jobQueue: PQueue = new PQueue({ concurrency: env.PIPELINE_CONCURRENCY });
