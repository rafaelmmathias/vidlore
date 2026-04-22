#!/usr/bin/env node
/**
 * Sobe tudo (containers + API + Web) com um comando só.
 *
 * Uso via npm scripts:
 *   npm run dev:mac     → CPU (docker-compose.yml apenas)
 *   npm run dev:win     → GPU NVIDIA (adiciona docker-compose.gpu.yml)
 *
 * Passos:
 *   1. `docker compose up -d` com a combinação de files certa.
 *   2. Aguarda ollama (:11434) + whisper (:8000) ficarem responsivos.
 *   3. Aguarda ollama ter os dois modelos puxados (ollama-init terminou).
 *   4. Roda `pnpm dev` (turbo) no terminal. Ctrl+C encerra só o dev.
 *      Containers seguem rodando — pare com `npm run stack:down`.
 */

import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const IS_WIN = process.platform === 'win32';
const useGpu = process.argv.includes('--gpu');
const label = useGpu ? 'GPU (NVIDIA)' : 'CPU';

const composeFiles = useGpu
  ? ['-f', 'docker-compose.yml', '-f', 'docker-compose.gpu.yml']
  : ['-f', 'docker-compose.yml'];

// ─────────────────────────────────────────────────────────────
// helpers
// ─────────────────────────────────────────────────────────────

function runInherit(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: 'inherit', shell: IS_WIN });
    p.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(' ')} → exit ${code}`)),
    );
    p.on('error', reject);
  });
}

async function probeUrl(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    return res.ok ? res : null;
  } catch {
    return null;
  }
}

async function waitFor(name, probe, { timeoutMs = 15 * 60 * 1000, intervalMs = 2000 } = {}) {
  const start = Date.now();
  let firstTick = true;
  while (Date.now() - start < timeoutMs) {
    const ok = await probe();
    if (ok) {
      process.stdout.write(`\r✔  ${name} pronto${' '.repeat(20)}\n`);
      return;
    }
    const secs = Math.floor((Date.now() - start) / 1000);
    process.stdout.write(`\r…  aguardando ${name} (${secs}s)${firstTick ? '' : ''}`);
    firstTick = false;
    await sleep(intervalMs);
  }
  throw new Error(`${name} não respondeu em ${Math.round(timeoutMs / 1000)}s`);
}

async function ollamaHasModels() {
  const res = await probeUrl('http://localhost:11434/api/tags');
  if (!res) return false;
  const data = await res.json().catch(() => null);
  if (!data) return false;
  const names = (data.models ?? []).map((m) => m.name ?? '');
  const hasChat = names.some((n) => n.startsWith('llama3.1'));
  const hasEmbed = names.some((n) => n.startsWith('nomic-embed'));
  return hasChat && hasEmbed;
}

// ─────────────────────────────────────────────────────────────
// main
// ─────────────────────────────────────────────────────────────

console.log(`▸ Modo: ${label}`);
console.log(`▸ Subindo containers (docker compose ${composeFiles.join(' ')} up -d)...\n`);
await runInherit('docker', ['compose', ...composeFiles, 'up', '-d']);

console.log('\n▸ Aguardando serviços saudáveis...');
await Promise.all([
  waitFor('ollama http (:11434)', () => probeUrl('http://localhost:11434/api/tags')),
  waitFor('whisper http (:8000)', () => probeUrl('http://localhost:8000/v1/models')),
]);

console.log('▸ Aguardando ollama-init terminar de puxar os modelos...');
console.log('  (na primeira vez isso baixa ~5GB — pode levar alguns minutos)');
await waitFor('modelos no ollama (llama3.1 + nomic-embed-text)', ollamaHasModels);

console.log('\n▸ Subindo API + Web via `pnpm dev`...');
console.log('  Ctrl+C pra parar. Containers continuam — use `npm run stack:down` pra parar tudo.\n');

const dev = spawn('pnpm', ['dev'], { stdio: 'inherit', shell: IS_WIN });

const shutdown = () => {
  if (dev && !dev.killed) dev.kill('SIGINT');
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
dev.on('exit', (code) => process.exit(code ?? 0));
