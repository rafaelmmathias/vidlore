import { useState } from 'react';
import { Link } from 'react-router';
import { Search as SearchIcon } from 'lucide-react';
import type { SearchResponse } from '@vidlore/shared';
import { api, ApiError } from '../lib/api';

export function SearchPage() {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResponse | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.search({ query: q, top_k: 10 });
      setResults(res);
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : String(err);
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Buscar</h1>
        <p className="mt-1 text-sm text-slate-600">
          Consulta em linguagem natural sobre os vídeos indexados.
        </p>
      </header>

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-2"
      >
        <SearchIcon className="ml-2 h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder='Ex.: "o que decidimos sobre o deploy?"'
          className="flex-1 bg-transparent px-1 py-1.5 text-sm focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || !query.trim()}
          className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {loading ? 'Buscando...' : 'Buscar'}
        </button>
      </form>

      {error && (
        <p className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
      )}

      {results && (
        <section className="space-y-4">
          <p className="text-sm text-slate-600">
            {results.results.length > 0
              ? `${results.results.length} resultado(s) para "${results.query}"`
              : `Nenhum resultado para "${results.query}"`}
          </p>

          {results.results.map((r) => (
            <article
              key={r.video_id}
              className="rounded-lg border border-slate-200 bg-white p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <Link
                  to={`/videos/${r.video_id}`}
                  className="text-base font-semibold text-slate-900 hover:text-indigo-700"
                >
                  {r.file_name}
                </Link>
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                  score {r.relevance_score.toFixed(3)}
                </span>
              </div>

              <p className="mt-2 text-sm text-slate-700">{r.why_matches}</p>

              {r.matched_snippets.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {r.matched_snippets.map((s) => (
                    <li key={s.chunk_id}>
                      <Link
                        to={`/videos/${r.video_id}?t=${s.start_ms}`}
                        className="block rounded-md bg-slate-50 px-3 py-2 text-sm transition-colors hover:bg-indigo-50"
                        title="Abrir vídeo neste trecho"
                      >
                        <span className="mr-2 font-mono text-xs text-indigo-700">
                          {s.timestamp}
                        </span>
                        <span className="text-slate-800">{s.text}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}

              {r.summary && (
                <p className="mt-3 line-clamp-2 text-xs text-slate-500">{r.summary}</p>
              )}
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
