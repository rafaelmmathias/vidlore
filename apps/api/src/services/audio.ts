import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ffmpeg from 'fluent-ffmpeg';
import { logger } from '../lib/logger.js';

// ffmpeg-static usa `export =` — createRequire é mais seguro que import default em ESM
import { createRequire } from 'node:module';
const ffmpegPath: string | null = createRequire(import.meta.url)('ffmpeg-static') as string | null;
if (ffmpegPath) ffmpeg.setFfmpegPath(ffmpegPath);

/**
 * Extrai áudio do vídeo pra WAV 16kHz mono 16-bit PCM
 * (formato canônico pra whisper + derivados).
 *
 * Idempotente: se audio.wav já existe com tamanho > 0, retorna o path
 * existente sem re-extrair.
 *
 * @param videoPath  caminho absoluto do arquivo de vídeo
 * @param workDir    pasta de trabalho (normalmente o tmpDir do pipeline)
 * @returns          { audioPath, durationS } — durationS pode ser 0 se ffprobe falhar
 */
export async function extractAudio(
  videoPath: string,
  workDir: string,
): Promise<{ audioPath: string; durationS: number }> {
  const audioPath = join(workDir, 'audio.wav');

  // Dedup rápida: já existe, pula extração mas ainda tenta pegar duration.
  if (existsSync(audioPath) && statSync(audioPath).size > 0) {
    logger.debug({ audioPath }, 'audio already extracted, skipping ffmpeg');
    const durationS = await probeDuration(videoPath).catch(() => 0);
    return { audioPath, durationS };
  }

  await new Promise<void>((resolvePromise, reject) => {
    ffmpeg(videoPath)
      .noVideo()
      .audioChannels(1)
      .audioFrequency(16000)
      .audioCodec('pcm_s16le')
      .format('wav')
      .on('end', () => resolvePromise())
      .on('error', (err) => reject(new Error(`ffmpeg failed: ${err.message}`)))
      .save(audioPath);
  });

  const durationS = await probeDuration(videoPath).catch(() => 0);
  logger.info({ audioPath, durationS }, 'audio extracted');
  return { audioPath, durationS };
}

/** Lê a duração do vídeo (em segundos) via ffprobe. */
function probeDuration(videoPath: string): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    ffmpeg.ffprobe(videoPath, (err, data) => {
      if (err) {
        reject(err);
        return;
      }
      const raw = data.format?.duration;
      const dur = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : 0;
      resolvePromise(Number.isFinite(dur) ? dur : 0);
    });
  });
}
