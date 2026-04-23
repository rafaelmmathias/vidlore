import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Lightbulb,
  ListTodo,
  RotateCw,
  Square,
  Tag,
  ArrowLeft,
} from 'lucide-react';
import type { ChunkLanguage, StructuredSummary, VideoFull } from '@vidlore/shared';
import { api } from '../lib/api';
import { useAsync, useInterval } from '../lib/hooks';
import { formatDate, formatDuration, formatTimestamp } from '../lib/format';
import { StatusBadge } from '../components/StatusBadge';

type SummaryLang = 'pt' | 'en';

const LANG_LABELS: Record<ChunkLanguage, string> = { pt: 'PT', en: 'EN', original: 'Orig' };

// ─── tiny shared style helpers ───────────────────────────────
const mono = { fontFamily: 'var(--font-mono)' } as const;
const surfaceCard = {
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
} as const;

function LangPills<T extends string>({
  options,
  value,
  labels,
  onChange,
}: {
  options: readonly T[];
  value: T;
  labels: Record<T, string>;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex gap-0.5">
      {options.map((o) => (
        <button
          key={o}
          onClick={() => onChange(o)}
          className="rounded px-2 py-0.5 text-[11px] font-medium transition-colors"
          style={{
            ...mono,
            background: value === o ? 'var(--color-amber-muted)' : 'transparent',
            color: value === o ? 'var(--color-amber)' : 'var(--color-text-muted)',
          }}
        >
          {labels[o]}
        </button>
      ))}
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────
export function VideoDetail() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const { data, error, loading, reload } = useAsync(() => api.getVideo(id!), [id]);

  const [transcriptLang, setTranscriptLang] = useState<ChunkLanguage>('pt');
  const [summaryLang, setSummaryLang] = useState<SummaryLang>('pt');
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const chunkScrollRef = useRef<HTMLDivElement>(null);
  const userScrolledRef = useRef(false);
  const scrollCooldownRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const programmaticScrollRef = useRef(false);
  const [currentTime, setCurrentTime] = useState(0);
  const seekedOnMount = useRef(false);

  // Computed before early returns so all hooks below can safely reference them
  const chunks = useMemo(() => {
    if (!data) return [] as VideoFull['chunks'];
    const hasOriginal = data.chunks.some((c) => c.language === 'original');
    const lang: ChunkLanguage = transcriptLang === 'original' && !hasOriginal ? 'pt' : transcriptLang;
    return data.chunks.filter((c) => c.language === lang);
  }, [data, transcriptLang]);

  const activeChunkIdx = useMemo(() => {
    const ms = currentTime * 1000;
    return chunks.findIndex((c) => c.start_ms <= ms && ms < c.end_ms);
  }, [chunks, currentTime]);

  const active = data?.status === 'queued' || data?.status === 'processing';
  useInterval(() => reload(), 2000, active);

  const initialTMs = useMemo(() => {
    const t = searchParams.get('t');
    if (!t) return null;
    const n = Number.parseInt(t, 10);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }, [searchParams]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const onTime = () => setCurrentTime(el.currentTime);
    const onLoaded = () => {
      if (seekedOnMount.current) return;
      if (initialTMs !== null) { el.currentTime = initialTMs / 1000; el.play().catch(() => {}); }
      seekedOnMount.current = true;
    };
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('loadedmetadata', onLoaded);
    if (el.readyState >= 1) onLoaded();
    return () => { el.removeEventListener('timeupdate', onTime); el.removeEventListener('loadedmetadata', onLoaded); };
  }, [initialTMs, data?.status]);

  // Auto-scroll: pin active chunk to top; pauses 3s when user manually scrolls
  useEffect(() => {
    if (activeChunkIdx < 0 || userScrolledRef.current) return;
    const container = chunkScrollRef.current;
    if (!container) return;
    const item = container.querySelector(`[data-idx="${activeChunkIdx}"]`) as HTMLElement | null;
    if (!item) return;
    programmaticScrollRef.current = true;
    const targetTop = item.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
    container.scrollTo({ top: targetTop, behavior: 'smooth' });
    const t = setTimeout(() => { programmaticScrollRef.current = false; }, 600);
    return () => clearTimeout(t);
  }, [activeChunkIdx]);

  if (!id) return null;
  if (loading && !data) return <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>Carregando…</p>;
  if (error && !data) return <p className="text-sm" style={{ color: 'var(--color-rose)' }}>Erro: {error.message}</p>;
  if (!data) return <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>Vídeo não encontrado.</p>;

  const activeChunk = activeChunkIdx >= 0 ? chunks[activeChunkIdx] : null;

  const canPlay = data.status === 'done';
  const summaryText = (summaryLang === 'pt' ? data.summary.pt_br : data.summary.en_us) ?? '';
  const structured = summaryLang === 'pt' ? data.structured_summary.pt_br : data.structured_summary.en_us;

  function seekTo(ms: number) {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = ms / 1000;
    el.play().catch(() => {});
  }

  function seekToPrev() {
    if (activeChunkIdx > 0) seekTo(chunks[activeChunkIdx - 1]!.start_ms);
    else if (chunks.length > 0) seekTo(0);
  }

  function seekToNext() {
    if (activeChunkIdx >= 0 && activeChunkIdx < chunks.length - 1) {
      seekTo(chunks[activeChunkIdx + 1]!.start_ms);
    }
  }

  async function handleRetry() {
    if (!id) return;
    setRetrying(true); setRetryError(null);
    try { await api.retryVideo(id); await reload(); }
    catch (err) { setRetryError(err instanceof Error ? err.message : String(err)); }
    finally { setRetrying(false); }
  }

  async function handleCancel() {
    if (!id) return;
    if (!window.confirm('Parar o processamento deste vídeo?')) return;
    setCancelling(true); setCancelError(null);
    try { await api.cancelVideo(id); await reload(); }
    catch (err) { setCancelError(err instanceof Error ? err.message : String(err)); }
    finally { setCancelling(false); }
  }

  const hasSummary = !!(data.summary.pt_br || data.summary.en_us || structured);

  return (
    <div className="space-y-5">
      {/* Top bar */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <Link
            to="/"
            className="shrink-0 inline-flex items-center gap-1 text-xs transition-colors"
            style={{ color: 'var(--color-text-muted)', ...mono }}
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--color-amber)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--color-text-muted)')}
          >
            <ArrowLeft className="h-3 w-3" />
            Biblioteca
          </Link>
          <div
            className="hidden sm:block h-3.5 w-px shrink-0"
            style={{ background: 'var(--color-border)' }}
          />
          <h1
            className="hidden sm:block truncate text-base font-semibold"
            style={{ fontFamily: 'var(--font-display)', color: 'var(--color-text)' }}
            title={data.file_name}
          >
            {data.file_name}
          </h1>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          {data.original_lang && (
            <span
              className="rounded px-1.5 py-0.5 text-[10px]"
              style={{ ...mono, background: 'var(--color-surface-hi)', border: '1px solid var(--color-border)', color: 'var(--color-text-muted)' }}
            >
              {data.original_lang}
            </span>
          )}
          <StatusBadge status={data.status} />
          {active && (
            <button
              onClick={handleCancel}
              disabled={cancelling}
              className="inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] transition-colors disabled:opacity-50"
              style={{ ...mono, border: '1px solid rgba(248,113,113,0.3)', background: 'var(--color-rose-muted)', color: 'var(--color-rose)' }}
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              {cancelling ? 'Parando…' : 'Parar'}
            </button>
          )}
        </div>
      </div>

      {/* Mobile filename */}
      <h1
        className="sm:hidden text-lg font-semibold break-all"
        style={{ fontFamily: 'var(--font-display)', color: 'var(--color-text)' }}
      >
        {data.file_name}
      </h1>

      {cancelError && (
        <p className="rounded-md px-3 py-2 text-sm" style={{ background: 'var(--color-rose-muted)', color: 'var(--color-rose)' }}>
          {cancelError}
        </p>
      )}

      {/* Failed state */}
      {data.status === 'failed' && (
        <div
          className="flex items-start gap-3 rounded-lg p-4"
          style={{ background: 'var(--color-rose-muted)', border: '1px solid rgba(248,113,113,0.2)' }}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--color-rose)' }} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold" style={{ color: 'var(--color-rose)' }}>Processamento falhou</p>
            {data.error && <p className="mt-1 text-xs break-words" style={{ color: 'var(--color-text-muted)' }}>{data.error}</p>}
            {retryError && <p className="mt-1 text-xs" style={{ color: 'var(--color-rose)' }}>{retryError}</p>}
          </div>
          <button
            onClick={handleRetry}
            disabled={retrying}
            className="shrink-0 inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium disabled:opacity-50"
            style={{ background: 'var(--color-rose)', color: '#fff', ...mono }}
          >
            <RotateCw className={`h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`} />
            {retrying ? 'Re-enfileirando…' : 'Tentar de novo'}
          </button>
        </div>
      )}

      {/* ── Split panel ─────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[55fr_45fr] lg:items-start">

        {/* LEFT — video + controls + summary (sticky on desktop) */}
        <div className="space-y-4 lg:sticky lg:top-6">

          {/* Video player */}
          {canPlay ? (
            <div
              className="overflow-hidden rounded-xl"
              style={{ background: '#000', border: '1px solid var(--color-border)' }}
            >
              <video
                ref={videoRef}
                src={api.streamUrl(id)}
                controls
                preload="metadata"
                className="h-auto max-h-[50vh] w-full block"
              />
            </div>
          ) : (
            /* Processing placeholder */
            <div
              className="flex items-center justify-center rounded-xl"
              style={{
                height: '280px',
                background: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
              }}
            >
              <div className="text-center">
                <div
                  className="mx-auto mb-3 h-10 w-10 rounded-full flex items-center justify-center"
                  style={{ background: 'var(--color-amber-muted)' }}
                >
                  <div
                    className="h-3 w-3 rounded-full animate-pulse"
                    style={{ background: 'var(--color-amber)' }}
                  />
                </div>
                <p className="text-xs" style={{ ...mono, color: 'var(--color-text-muted)' }}>
                  {data.status === 'queued' ? 'aguardando…' : 'processando…'}
                </p>
              </div>
            </div>
          )}

          {/* Chunk navigator */}
          {canPlay && chunks.length > 0 && (
            <div
              className="rounded-lg overflow-hidden"
              style={surfaceCard}
            >
              {/* Mini timeline */}
              <div className="flex gap-px px-4 pt-3 pb-1" aria-hidden>
                {chunks.map((c, i) => {
                  const isAct = i === activeChunkIdx;
                  const isPast = i < activeChunkIdx;
                  return (
                    <button
                      key={c.id}
                      onClick={() => seekTo(c.start_ms)}
                      title={formatTimestamp(c.start_ms)}
                      className="h-1.5 flex-1 rounded-sm transition-all"
                      style={{
                        background: isAct
                          ? 'var(--color-amber)'
                          : isPast
                            ? 'rgba(245,166,35,0.35)'
                            : 'var(--color-border)',
                        transform: isAct ? 'scaleY(1.6)' : 'scaleY(1)',
                        boxShadow: isAct ? '0 0 6px var(--color-amber)' : 'none',
                      }}
                    />
                  );
                })}
              </div>

              {/* Prev / info / next */}
              <div className="flex items-center gap-2 px-4 py-2.5">
                <button
                  onClick={seekToPrev}
                  disabled={activeChunkIdx <= 0 && currentTime < 1}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs transition-colors disabled:opacity-30"
                  style={{ ...mono, color: 'var(--color-text-muted)', background: 'var(--color-surface-hi)' }}
                  onMouseEnter={e => (e.currentTarget.style.color = 'var(--color-text)')}
                  onMouseLeave={e => (e.currentTarget.style.color = 'var(--color-text-muted)')}
                >
                  <ChevronLeft className="h-3 w-3" />
                  Anterior
                </button>

                <div className="flex-1 text-center">
                  {activeChunk ? (
                    <>
                      <p className="text-[10px]" style={{ ...mono, color: 'var(--color-amber)' }}>
                        {formatTimestamp(activeChunk.start_ms)} → {formatTimestamp(activeChunk.end_ms)}
                      </p>
                      <p className="text-[10px]" style={{ ...mono, color: 'var(--color-text-dim)' }}>
                        {activeChunkIdx + 1} / {chunks.length}
                      </p>
                    </>
                  ) : (
                    <p className="text-[10px]" style={{ ...mono, color: 'var(--color-text-dim)' }}>
                      {chunks.length} segmentos
                    </p>
                  )}
                </div>

                <button
                  onClick={seekToNext}
                  disabled={activeChunkIdx >= chunks.length - 1}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs transition-colors disabled:opacity-30"
                  style={{ ...mono, color: 'var(--color-text-muted)', background: 'var(--color-surface-hi)' }}
                  onMouseEnter={e => (e.currentTarget.style.color = 'var(--color-text)')}
                  onMouseLeave={e => (e.currentTarget.style.color = 'var(--color-text-muted)')}
                >
                  Próximo
                  <ChevronRight className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}

          {/* Meta row */}
          <div className="flex flex-wrap items-center gap-3 px-1">
            <span className="text-xs" style={{ ...mono, color: 'var(--color-text-muted)' }}>
              {formatDuration(data.duration_s)}
            </span>
            {data.processed_at && (
              <span className="text-xs" style={{ ...mono, color: 'var(--color-text-dim)' }}>
                {formatDate(data.processed_at)}
              </span>
            )}
          </div>

          {/* Summary */}
          {hasSummary && (
            <div className="rounded-lg overflow-hidden" style={surfaceCard}>
              <div
                className="flex items-center justify-between px-4 py-3"
                style={{ borderBottom: '1px solid var(--color-border-subtle)' }}
              >
                <span className="text-[10px] uppercase tracking-widest" style={{ ...mono, color: 'var(--color-text-muted)' }}>
                  Resumo
                </span>
                <LangPills
                  options={['pt', 'en'] as const}
                  value={summaryLang}
                  labels={{ pt: 'PT', en: 'EN' }}
                  onChange={setSummaryLang}
                />
              </div>
              <div className="px-4 py-3">
                {summaryText ? (
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--color-text-muted)' }}>
                    {summaryText}
                  </p>
                ) : (
                  <p className="text-sm" style={{ color: 'var(--color-text-dim)' }}>—</p>
                )}
              </div>
            </div>
          )}

          {/* Structured summary */}
          {structured && (
            <StructuredGrid structured={structured} lang={summaryLang} />
          )}
        </div>

        {/* RIGHT — chunk transcript panel (sticky, independent scroll) */}
        <div
          className="flex flex-col rounded-xl overflow-hidden lg:sticky lg:top-6"
          style={{
            ...surfaceCard,
            maxHeight: 'calc(100vh - 3rem)',
          }}
        >
          {/* Panel header */}
          <div
            className="flex shrink-0 items-center justify-between px-4 py-3"
            style={{ borderBottom: '1px solid var(--color-border)' }}
          >
            <div className="flex items-center gap-2">
              <span className="text-[10px] uppercase tracking-widest" style={{ ...mono, color: 'var(--color-text-muted)' }}>
                Transcrição
              </span>
              {chunks.length > 0 && (
                <span className="text-[10px]" style={{ ...mono, color: 'var(--color-text-dim)' }}>
                  {chunks.length} seg
                </span>
              )}
            </div>
            <LangPills
              options={['pt', 'en', 'original'] as const}
              value={transcriptLang}
              labels={LANG_LABELS}
              onChange={setTranscriptLang}
            />
          </div>

          {/* Chunk list — scrollable */}
          <div
            ref={chunkScrollRef}
            className="flex-1 overflow-y-auto"
            onScroll={() => {
              if (programmaticScrollRef.current) return;
              userScrolledRef.current = true;
              if (scrollCooldownRef.current) clearTimeout(scrollCooldownRef.current);
              scrollCooldownRef.current = setTimeout(() => { userScrolledRef.current = false; }, 3000);
            }}
          >
            {chunks.length > 0 ? (
              <ul>
                {chunks.map((c, i) => (
                  <ChunkItem
                    key={c.id}
                    chunk={c}
                    index={i}
                    isActive={i === activeChunkIdx}
                    canSeek={canPlay}
                    onSeek={() => seekTo(c.start_ms)}
                  />
                ))}
              </ul>
            ) : (
              <div className="flex items-center justify-center h-32">
                <p className="text-sm" style={{ color: 'var(--color-text-dim)' }}>
                  {canPlay ? 'Sem chunks.' : 'Disponível após processamento.'}
                </p>
              </div>
            )}
          </div>

          {/* Full transcript accordion */}
          <div style={{ borderTop: '1px solid var(--color-border)' }}>
            <button
              onClick={() => setTranscriptOpen((o) => !o)}
              className="flex w-full items-center justify-between px-4 py-2.5 text-xs transition-colors"
              style={{
                ...mono,
                color: transcriptOpen ? 'var(--color-text)' : 'var(--color-text-muted)',
                background: transcriptOpen ? 'var(--color-surface-hi)' : 'transparent',
              }}
              onMouseEnter={e => (e.currentTarget.style.background = 'var(--color-surface-hi)')}
              onMouseLeave={e => { if (!transcriptOpen) e.currentTarget.style.background = 'transparent'; }}
            >
              <span className="uppercase tracking-widest text-[10px]">Texto completo</span>
              {transcriptOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            </button>
            {transcriptOpen && (
              <div
                className="max-h-56 overflow-y-auto px-4 py-3"
                style={{ borderTop: '1px solid var(--color-border-subtle)' }}
              >
                <p className="text-xs leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--color-text-muted)' }}>
                  {pickTranscript(data, transcriptLang) || '—'}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Chunk item ───────────────────────────────────────────────
function ChunkItem({
  chunk,
  index,
  isActive,
  canSeek,
  onSeek,
}: {
  chunk: VideoFull['chunks'][number];
  index: number;
  isActive: boolean;
  canSeek: boolean;
  onSeek: () => void;
}) {
  return (
    <li
      data-idx={index}
      style={{
        borderTop: index > 0 ? '1px solid var(--color-border-subtle)' : 'none',
        borderLeft: `2px solid ${isActive ? 'var(--color-amber)' : 'transparent'}`,
        background: isActive ? 'var(--color-amber-muted)' : 'transparent',
        transition: 'background 0.12s ease, border-color 0.12s ease',
      }}
    >
      <button
        type="button"
        onClick={onSeek}
        disabled={!canSeek}
        className="flex w-full gap-3 px-4 py-2.5 text-left disabled:cursor-default"
        onMouseEnter={e => { if (!isActive) (e.currentTarget.parentElement as HTMLElement).style.background = 'var(--color-surface-hi)'; }}
        onMouseLeave={e => { if (!isActive) (e.currentTarget.parentElement as HTMLElement).style.background = 'transparent'; }}
      >
        {/* Timestamp */}
        <div className="w-24 shrink-0 pt-px space-y-0.5">
          <p
            className="text-[10px] leading-none"
            style={{
              ...mono,
              color: isActive ? 'var(--color-amber)' : 'var(--color-text-muted)',
            }}
          >
            {formatTimestamp(chunk.start_ms)}
          </p>
          <p className="text-[10px] leading-none" style={{ ...mono, color: 'var(--color-text-dim)' }}>
            {formatTimestamp(chunk.end_ms)}
          </p>
        </div>
        {/* Text */}
        <p
          className="flex-1 text-[13px] leading-relaxed"
          style={{ color: isActive ? 'var(--color-text)' : 'var(--color-text-muted)' }}
        >
          {chunk.text}
        </p>
      </button>
    </li>
  );
}

// ─── Structured grid ──────────────────────────────────────────
function StructuredGrid({ structured, lang }: { structured: StructuredSummary; lang: SummaryLang }) {
  const { topics, key_insights, decisions, action_items } = structured;
  const l = lang === 'pt'
    ? { topics: 'Tópicos', insights: 'Insights', decisions: 'Decisões', actions: 'Ações' }
    : { topics: 'Topics', insights: 'Insights', decisions: 'Decisions', actions: 'Actions' };

  const cards = [
    { label: l.topics, items: topics, Icon: Tag },
    { label: l.insights, items: key_insights, Icon: Lightbulb },
    { label: l.decisions, items: decisions, Icon: CheckCircle2 },
    { label: l.actions, items: action_items, Icon: ListTodo },
  ];

  return (
    <div className="grid grid-cols-2 gap-2">
      {cards.map(({ label, items, Icon }) => (
        <div key={label} className="rounded-lg p-3.5" style={surfaceCard}>
          <div className="mb-2.5 flex items-center gap-1.5">
            <Icon className="h-3 w-3 shrink-0" style={{ color: 'var(--color-amber)' }} />
            <span className="text-[10px] uppercase tracking-widest" style={{ ...mono, color: 'var(--color-text-muted)' }}>
              {label}
            </span>
          </div>
          {items.length > 0 ? (
            <ul className="space-y-1">
              {items.map((item, i) => (
                <li key={i} className="flex gap-1.5">
                  <span className="shrink-0 mt-px text-[10px]" style={{ ...mono, color: 'var(--color-amber)' }}>—</span>
                  <span className="text-xs leading-relaxed" style={{ color: 'var(--color-text-muted)' }}>{item}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs" style={{ color: 'var(--color-text-dim)' }}>—</p>
          )}
        </div>
      ))}
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────
function pickTranscript(v: VideoFull, lang: ChunkLanguage): string {
  switch (lang) {
    case 'pt': return v.transcripts.pt_br;
    case 'en': return v.transcripts.en_us;
    case 'original': return v.transcripts.original;
  }
}
