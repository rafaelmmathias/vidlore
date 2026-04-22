# Vidlore

Plataforma para transcrever, resumir e indexar semanticamente uma biblioteca de vídeos. Stack monorepo em TypeScript com frontend React e backend Node.

## Estrutura

```
apps/
  api/            Backend (Express 5, better-sqlite3, sqlite-vec, Vercel AI SDK)
    storage/      Dados do backend (vídeos + DB). Autocontido.
  web/            Frontend (Vite 6, React 19, Tailwind v4, React Router 7)
packages/
  shared/         Zod schemas + tipos compartilhados (fonte única da verdade)
```

Videos brutos vivem em `apps/api/storage/videos/`. Depois de processados, são movidos para `apps/api/storage/videos/processed/<id>/`. Não reprocessa — dedup por sha256.

## Requisitos

- Node 22+
- pnpm 9+
- ffmpeg instalado no host da API
- Serviço local OpenAI-compatible para chat + embeddings (ex.: [Ollama](https://ollama.com/))
- Serviço local OpenAI-compatible para transcrição (ex.: [faster-whisper-server](https://github.com/fedirz/faster-whisper-server))

## Setup

```bash
# na raiz do monorepo
pnpm install

cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env

# sobe tudo (api em :3001, web em :5173)
pnpm dev
```

### AI local (padrão)

O `.env.example` já vem apontando para:

- **Ollama** em `http://localhost:11434/v1` (chat + embeddings)
  - `ollama pull llama3.1:8b`
  - `ollama pull nomic-embed-text`
- **faster-whisper-server** em `http://localhost:8000/v1` (transcrição)
  - Qualquer servidor que implemente `POST /v1/audio/transcriptions` compatível com OpenAI funciona.

### Trocar para OpenAI

No `apps/api/.env`:

```bash
AI_CHAT_PROVIDER=openai
AI_CHAT_MODEL=gpt-4o-mini

AI_EMBED_PROVIDER=openai
AI_EMBED_MODEL=text-embedding-3-small
AI_EMBED_DIM=1536

AI_TRANSCRIBE_PROVIDER=openai
AI_TRANSCRIBE_MODEL=whisper-1

OPENAI_API_KEY=sk-...
```

Se mudar `AI_EMBED_DIM`, os embeddings existentes precisam ser regenerados (a virtual table `chunk_vec` usa a dimensão ativa).

## Frontend em outra máquina

1. No backend, confirme `HOST=0.0.0.0` e adicione a origem do frontend em `CORS_ORIGINS`.
2. No frontend, em `apps/web/.env`:
   ```bash
   VITE_API_BASE_URL=http://<ip-do-backend>:3001
   ```

## Scripts

```bash
pnpm dev         # turbo: api + web juntos
pnpm build       # build de produção de ambos
pnpm typecheck   # tsc em todos os workspaces
pnpm lint        # (placeholder — configurar eslint quando quiser)
```

Individual:

```bash
pnpm --filter @vidlore/api dev
pnpm --filter @vidlore/web dev
```

## Roadmap

- **Fase 1 (atual)** — UI + esqueleto. Pipeline stub, busca mockada. Permite validar UX e o contrato ponta a ponta.
- **Fase 2** — Pipeline real: ffmpeg → Whisper → tradução (pt-BR/en-US) → chunker → embeddings → resumo estruturado.
- **Fase 3** — Busca semântica real via `sqlite-vec` + explicação gerada por LLM.
- **Fase 4** — Polimento: SSE para progresso, reprocessamento forçado, marcação de incerteza no transcript, upload via UI.
