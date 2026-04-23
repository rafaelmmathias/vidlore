import {
  HealthResponse,
  PendingVideo,
  ProcessVideoRequest,
  ProcessVideoResponse,
  SearchRequest,
  SearchResponse,
  VideoFull,
  VideoStatusResponse,
  VideoSummary,
} from '@vidlore/shared';
import { z } from 'zod';

/**
 * Base URL da API.
 * - Em dev na mesma máquina: vazio → o proxy do Vite cuida.
 * - Outra máquina da rede: setar VITE_API_BASE_URL no .env.
 */
const BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';

type HttpMethod = 'GET' | 'POST' | 'DELETE';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(
  method: HttpMethod,
  path: string,
  schema: z.ZodType<T>,
  body?: unknown,
): Promise<T> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  const res = await fetch(`${BASE_URL}${path}`, init);

  if (!res.ok) {
    let errBody: unknown;
    try {
      errBody = await res.json();
    } catch {
      errBody = await res.text();
    }
    throw new ApiError(res.status, `API ${method} ${path} failed: ${res.status}`, errBody);
  }

  const data: unknown = await res.json();
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    console.error('API response validation failed', parsed.error.flatten());
    throw new ApiError(res.status, 'invalid_response_shape', parsed.error.flatten());
  }
  return parsed.data;
}

// ─────────────────────────────────────────────────────────────
// Endpoints tipados
// ─────────────────────────────────────────────────────────────

export const api = {
  health: () => request('GET', '/api/health', HealthResponse),

  listVideos: () => request('GET', '/api/videos', z.array(VideoSummary)),

  getVideo: (id: string) => request('GET', `/api/videos/${id}`, VideoFull),

  getVideoStatus: (id: string) =>
    request('GET', `/api/videos/${id}/status`, VideoStatusResponse),

  listPending: () => request('GET', '/api/videos/pending', z.array(PendingVideo)),

  processVideo: (body: ProcessVideoRequest) =>
    request('POST', '/api/videos/process', ProcessVideoResponse, body),

  retryVideo: (id: string) =>
    request('POST', `/api/videos/${id}/retry`, ProcessVideoResponse),

  cancelVideo: (id: string) =>
    request('POST', `/api/videos/${id}/cancel`, ProcessVideoResponse),

  /** URL absoluta pro arquivo de vídeo, compatível com `<video src>`. */
  streamUrl: (id: string) => `${BASE_URL}/api/videos/${id}/stream`,

  deleteVideo: (id: string) =>
    request('DELETE', `/api/videos/${id}`, z.object({ ok: z.literal(true) })),

  search: (body: SearchRequest) => request('POST', '/api/search', SearchResponse, body),
};
