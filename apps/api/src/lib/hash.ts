import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

/** Calcula o SHA-256 de um arquivo em stream (memória constante). */
export function hashFile(filePath: string): Promise<string> {
  return new Promise((resolvePromise, rejectPromise) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('error', rejectPromise);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolvePromise(hash.digest('hex')));
  });
}
