import { z } from 'zod';
import { ChunkLanguage } from './video.js';

/** Request de busca semântica. */
export const SearchRequest = z.object({
  query: z.string().min(1),
  top_k: z.number().int().positive().max(50).default(5),
  language: ChunkLanguage.optional(),
});
export type SearchRequest = z.infer<typeof SearchRequest>;

/** Trecho de transcrição que casou com a busca. */
export const MatchedSnippet = z.object({
  chunk_id: z.number().int(),
  start_ms: z.number().int().nonnegative(),
  end_ms: z.number().int().nonnegative(),
  timestamp: z.string(), // formato HH:MM:SS.mmm
  text: z.string(),
  score: z.number(),
});
export type MatchedSnippet = z.infer<typeof MatchedSnippet>;

/** Resultado de busca agregado por vídeo. */
export const SearchResult = z.object({
  video_id: z.string(),
  file_name: z.string(),
  relevance_score: z.number(),
  matched_snippets: z.array(MatchedSnippet),
  summary: z.string(),
  /** Explicação curta gerada por LLM sobre por que o vídeo casou. */
  why_matches: z.string(),
});
export type SearchResult = z.infer<typeof SearchResult>;

export const SearchResponse = z.object({
  query: z.string(),
  results: z.array(SearchResult),
});
export type SearchResponse = z.infer<typeof SearchResponse>;
