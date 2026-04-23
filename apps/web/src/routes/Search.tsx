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
        err instanceof ApiError ? err.message
        : err instanceof Error ? err.message
        : String(err);
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <header>
        <h1
          className="text-3xl font-bold"
          style={{ fontFamily: 'var(--font-display)', color: 'var(--color-text)' }}
        >
          Buscar
        </h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--color-text-muted)' }}>
          Consulta em linguagem natural sobre os vídeos indexados.
        </p>
      </header>

      {/* Search form */}
      <form onSubmit={handleSubmit}>
        <div
          className="flex items-center gap-2 rounded-lg px-4 py-3 transition-colors"
          style={{
            background: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
          }}
          onFocusCapture={e => (e.currentTarget.style.borderColor = 'var(--color-amber)')}
          onBlurCapture={e => (e.currentTarget.style.borderColor = 'var(--color-border)')}
        >
          <SearchIcon className="h-4 w-4 shrink-0" style={{ color: 'var(--color-text-muted)' }} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='Ex.: "o que decidimos sobre o deploy?"'
            className="flex-1 bg-transparent text-sm focus:outline-none"
            style={{ color: 'var(--color-text)' }}
          />
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="rounded-md px-4 py-1.5 text-sm font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-40"
            style={{ background: 'var(--color-amber)', color: '#0a0a0c' }}
            onMouseEnter={e => { if (query.trim() && !loading) e.currentTarget.style.filter = 'brightness(0.88)'; }}
            onMouseLeave={e => { e.currentTarget.style.filter = ''; }}
          >
            {loading ? 'Buscando…' : 'Buscar'}
          </button>
        </div>
      </form>

      {error && (
        <p
          className="rounded-md px-3 py-2 text-sm"
          style={{ background: 'var(--color-rose-muted)', color: 'var(--color-rose)' }}
        >
          {error}
        </p>
      )}

      {results && (
        <section className="space-y-4">
          <p className="text-xs" style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-text-muted)' }}>
            {results.results.length > 0
              ? `${results.results.length} resultado(s) para "${results.query}"`
              : `Nenhum resultado para "${results.query}"`}
          </p>

          {results.results.map((r) => (
            <article
              key={r.video_id}
              className="rounded-lg overflow-hidden"
              style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
            >
              {/* Card header */}
              <div
                className="flex items-center justify-between px-5 py-3.5"
                style={{ borderBottom: '1px solid var(--color-border-subtle)' }}
              >
                <Link
                  to={`/videos/${r.video_id}`}
                  className="text-sm font-medium transition-colors"
                  style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-text)' }}
                  onMouseEnter={e => (e.currentTarget.style.color = 'var(--color-amber)')}
                  onMouseLeave={e => (e.currentTarget.style.color = 'var(--color-text)')}
                >
                  {r.file_name}
                </Link>
                <span
                  className="rounded px-2 py-0.5 text-xs"
                  style={{
                    fontFamily: 'var(--font-mono)',
                    background: 'var(--color-amber-muted)',
                    color: 'var(--color-amber)',
                    border: '1px solid rgba(245,166,35,0.2)',
                  }}
                >
                  {r.relevance_score.toFixed(3)}
                </span>
              </div>

              <div className="px-5 py-4 space-y-4">
                {/* Why matches */}
                {r.why_matches && (
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--color-text-muted)' }}>
                    {r.why_matches}
                  </p>
                )}

                {/* Snippets */}
                {r.matched_snippets.length > 0 && (
                  <ul className="space-y-1.5">
                    {r.matched_snippets.map((s) => (
                      <li key={s.chunk_id}>
                        <Link
                          to={`/videos/${r.video_id}?t=${s.start_ms}`}
                          className="flex gap-3 rounded-md px-3 py-2.5 text-sm transition-colors"
                          style={{
                            background: 'var(--color-surface-hi)',
                            borderLeft: '2px solid var(--color-amber)',
                          }}
                          onMouseEnter={e => (e.currentTarget.style.background = '#1f1f24')}
                          onMouseLeave={e => (e.currentTarget.style.background = 'var(--color-surface-hi)')}
                          title="Abrir vídeo neste trecho"
                        >
                          <span
                            className="shrink-0 pt-0.5 text-xs"
                            style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-amber)' }}
                          >
                            {s.timestamp}
                          </span>
                          <span style={{ color: 'var(--color-text-muted)' }}>{s.text}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}

                {/* Summary */}
                {r.summary && (
                  <p className="line-clamp-2 text-xs" style={{ color: 'var(--color-text-dim)' }}>
                    {r.summary}
                  </p>
                )}
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
