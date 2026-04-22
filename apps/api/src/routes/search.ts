import { Router } from 'express';
import { SearchRequest, type SearchResponse } from '@vidlore/shared';
import { listVideos } from '../db/videoRepo.js';

export const searchRouter: Router = Router();

/**
 * POST /api/search — busca semântica.
 *
 * Fase 1 (stub): retorna os vídeos `done` que batem texto em file_name/summary
 * com snippets fake — só pra UI ter o que renderizar.
 * Fase 3: substituir por query embedding + sqlite-vec similarity + LLM explanation.
 */
searchRouter.post('/', (req, res) => {
  const parsed = SearchRequest.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'invalid_body', issues: parsed.error.flatten() });
    return;
  }

  const { query, top_k } = parsed.data;
  const videos = listVideos().filter((v) => v.status === 'done');
  const needle = query.toLowerCase();

  const results = videos
    .map((v, idx) => {
      const summaryText = v.summary.pt_br ?? v.summary.en_us ?? '';
      const hay = `${v.file_name} ${summaryText}`.toLowerCase();
      const matches = hay.includes(needle);
      const score = matches ? 1 - idx * 0.05 : 0;
      return { v, score, summaryText };
    })
    .filter((r) => r.score > 0)
    .slice(0, top_k)
    .map(({ v, score, summaryText }) => ({
      video_id: v.id,
      file_name: v.file_name,
      relevance_score: Number(score.toFixed(3)),
      matched_snippets: [
        {
          chunk_id: 0,
          start_ms: 0,
          end_ms: 5000,
          timestamp: '00:00:00.000',
          text: `[STUB] Trecho que casou com "${query}".`,
          score: Number(score.toFixed(3)),
        },
      ],
      summary: summaryText,
      why_matches: `[STUB] Casou com "${query}" via busca textual simples (Fase 1).`,
    }));

  const body: SearchResponse = { query, results };
  res.json(body);
});
