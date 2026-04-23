import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Search, X, CornerDownLeft } from 'lucide-react';
import type { MatchedSnippet, SearchResult } from '@vidlore/shared';
import { api } from '../lib/api';

const mono = { fontFamily: 'var(--font-mono)' } as const;

type FlatItem = MatchedSnippet & { video_id: string; file_name: string };

function flatten(results: SearchResult[]): FlatItem[] {
  return results.flatMap((r) =>
    r.matched_snippets.map((s) => ({ ...s, video_id: r.video_id, file_name: r.file_name })),
  );
}

export function SpotlightSearch({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeItemRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const flatItems = results ? flatten(results) : [];

  function handleChange(q: string) {
    setQuery(q);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!q.trim()) { setResults(null); setLoading(false); return; }
    setLoading(true);
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await api.search({ query: q.trim(), top_k: 6 });
        setResults(res.results);
        setActiveIdx(0);
      } catch {}
      finally { setLoading(false); }
    }, 300);
  }

  function goTo(item: FlatItem) {
    navigate(`/videos/${item.video_id}?t=${item.start_ms}`);
    onClose();
  }

  useEffect(() => {
    activeItemRef.current?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => Math.min(i + 1, flatItems.length - 1));
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => Math.max(i - 1, 0));
      }
      if (e.key === 'Enter' && flatItems[activeIdx]) goTo(flatItems[activeIdx]);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flatItems, activeIdx]);

  let flatCursor = 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center"
      style={{ paddingTop: '14vh', background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(6px)' }}
      onClick={onClose}
    >
      <div
        className="mx-4 w-full max-w-2xl overflow-hidden rounded-2xl"
        style={{
          background: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          boxShadow: '0 32px 80px rgba(0,0,0,0.7), 0 0 0 1px rgba(255,255,255,0.03)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search input row */}
        <div className="flex items-center gap-3 px-5 py-4">
          <Search
            className="h-4 w-4 shrink-0 transition-colors"
            style={{ color: loading ? 'var(--color-amber)' : 'var(--color-text-muted)' }}
          />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => handleChange(e.target.value)}
            placeholder="Buscar em vídeos…"
            className="flex-1 bg-transparent text-base focus:outline-none"
            style={{ color: 'var(--color-text)' }}
          />
          {query && (
            <button onClick={() => { setQuery(''); setResults(null); inputRef.current?.focus(); }}>
              <X className="h-4 w-4 transition-colors" style={{ color: 'var(--color-text-muted)' }}
                onMouseEnter={e => (e.currentTarget.style.color = 'var(--color-text)')}
                onMouseLeave={e => (e.currentTarget.style.color = 'var(--color-text-muted)')}
              />
            </button>
          )}
          <kbd
            className="shrink-0 rounded px-1.5 py-0.5 text-[10px]"
            style={{ ...mono, background: 'var(--color-surface-hi)', color: 'var(--color-text-dim)', border: '1px solid var(--color-border)' }}
          >
            ESC
          </kbd>
        </div>

        {/* Divider */}
        {(results !== null || loading) && (
          <div style={{ height: '1px', background: 'var(--color-border)' }} />
        )}

        {/* Results */}
        {results !== null && (
          <div className="max-h-[52vh] overflow-y-auto">
            {flatItems.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm" style={{ color: 'var(--color-text-muted)' }}>
                Nenhum resultado para <span style={{ ...mono, color: 'var(--color-text)' }}>"{query}"</span>
              </p>
            ) : (
              results.map((r) => {
                const snippets = r.matched_snippets;
                return (
                  <div key={r.video_id}>
                    {/* Group header */}
                    <div
                      className="sticky top-0 flex items-center gap-2 px-5 py-2"
                      style={{
                        background: 'var(--color-surface-hi)',
                        borderBottom: '1px solid var(--color-border-subtle)',
                      }}
                    >
                      <span className="text-[11px] font-medium truncate" style={{ ...mono, color: 'var(--color-text-muted)' }}>
                        {r.file_name}
                      </span>
                      <span
                        className="ml-auto shrink-0 rounded px-1.5 py-0.5 text-[10px]"
                        style={{ ...mono, background: 'var(--color-amber-muted)', color: 'var(--color-amber)' }}
                      >
                        {r.relevance_score.toFixed(2)}
                      </span>
                    </div>

                    {/* Snippets */}
                    {snippets.map((s) => {
                      const idx = flatCursor++;
                      const isActive = idx === activeIdx;
                      const item: FlatItem = { ...s, video_id: r.video_id, file_name: r.file_name };
                      return (
                        <button
                          key={s.chunk_id}
                          ref={isActive ? activeItemRef : undefined}
                          className="flex w-full items-start gap-3 px-5 py-3 text-left transition-colors"
                          style={{
                            background: isActive ? 'var(--color-amber-muted)' : 'transparent',
                            borderLeft: `2px solid ${isActive ? 'var(--color-amber)' : 'transparent'}`,
                          }}
                          onClick={() => goTo(item)}
                          onMouseEnter={() => setActiveIdx(idx)}
                        >
                          <span
                            className="mt-px shrink-0 text-[11px]"
                            style={{ ...mono, color: isActive ? 'var(--color-amber)' : 'var(--color-text-muted)' }}
                          >
                            {s.timestamp}
                          </span>
                          <span
                            className="flex-1 text-sm leading-relaxed"
                            style={{ color: isActive ? 'var(--color-text)' : 'var(--color-text-muted)' }}
                          >
                            {s.text}
                          </span>
                          {isActive && (
                            <CornerDownLeft className="mt-1 h-3 w-3 shrink-0" style={{ color: 'var(--color-amber)' }} />
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Footer */}
        {flatItems.length > 0 && (
          <div
            className="flex items-center gap-4 px-5 py-2.5"
            style={{ borderTop: '1px solid var(--color-border)', background: 'var(--color-surface-hi)' }}
          >
            <span className="text-[10px]" style={{ ...mono, color: 'var(--color-text-dim)' }}>
              ↑↓ navegar
            </span>
            <span className="text-[10px]" style={{ ...mono, color: 'var(--color-text-dim)' }}>
              Enter abrir
            </span>
            <span className="text-[10px]" style={{ ...mono, color: 'var(--color-text-dim)' }}>
              Esc fechar
            </span>
            <span className="ml-auto text-[10px]" style={{ ...mono, color: 'var(--color-text-dim)' }}>
              {flatItems.length} resultado{flatItems.length !== 1 ? 's' : ''}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
