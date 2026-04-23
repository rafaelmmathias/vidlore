import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Lightbulb,
  ListTodo,
  RotateCw,
  Square,
  Tag,
} from 'lucide-react';
import type { ChunkLanguage, StructuredSummary, VideoFull } from '@vidlore/shared';
import { api } from '../lib/api';
import { useAsync, useInterval } from '../lib/hooks';
import { formatDate, formatDuration, formatTimestamp } from '../lib/format';
import { StatusBadge } from '../components/StatusBadge';

const TRANSCRIPT_LANG_LABEL: Record<ChunkLanguage, string> = {
  pt: 'Português',
  en: 'English',
  original: 'Original',
};

type SummaryLang = 'pt' | 'en';

export function VideoDetail() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const { data, error, loading, reload } = useAsync(() => api.getVideo(id!), [id]);
  const [transcriptLang, setTranscriptLang] = useState<ChunkLanguage>('pt');
  const [summaryLang, setSummaryLang] = useState<SummaryLang>('pt');
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Player + tempo atual pra highlight do chunk ativo.
  const videoRef = useRef<HTMLVideoElement>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const seekedOnMount = useRef(false);

  const active = data?.status === 'queued' || data?.status === 'processing';
  useInterval(() => reload(), 2000, active);

  // Deep link: /videos/:id?t=START_MS (a busca aponta pra cá).
  const initialTMs = useMemo(() => {
    const t = searchParams.get('t');
    if (!t) return null;
    const n = Number.parseInt(t, 10);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }, [searchParams]);

  // Liga listeners do player: timeupdate pra highlight, loadedmetadata pro seek
  // inicial. `data?.status` no dep pra re-vincular depois que o player aparece
  // (ele só é renderizado quando status === 'done').
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const onTime = () => setCurrentTime(el.currentTime);
    const onLoadedMeta = () => {
      if (seekedOnMount.current) return;
      if (initialTMs !== null) {
        el.currentTime = initialTMs / 1000;
        el.play().catch(() => {});
      }
      seekedOnMount.current = true;
    };
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('loadedmetadata', onLoadedMeta);
    if (el.readyState >= 1) onLoadedMeta();
    return () => {
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('loadedmetadata', onLoadedMeta);
    };
  }, [initialTMs, data?.status]);

  if (!id) return null;
  // Só mostra "Carregando…" no bootstrap (antes de ter qualquer data). Reloads
  // de polling não entram aqui — `useAsync` mantém `data` estável e o corpo
  // do componente continua renderizado, sem flicker.
  if (loading && !data) return <p className="text-slate-500">Carregando...</p>;
  if (error && !data) return <p className="text-rose-700">Erro: {error.message}</p>;
  if (!data) return <p className="text-slate-500">Vídeo não encontrado.</p>;

  const summaryText = pickSummary(data, summaryLang);
  const structured = pickStructured(data, summaryLang);

  // Chunks do idioma ativo; fallback pra pt se 'original' não tiver chunks
  // persistidos (o pipeline só salva pt + en no DB).
  const hasOriginalChunks = data.chunks.some((c) => c.language === 'original');
  const chunkLang: ChunkLanguage =
    transcriptLang === 'original' && !hasOriginalChunks ? 'pt' : transcriptLang;
  const chunksForLang = data.chunks.filter((c) => c.language === chunkLang);

  const currentMs = currentTime * 1000;
  const activeChunkId =
    chunksForLang.find((c) => c.start_ms <= currentMs && currentMs < c.end_ms)?.id ?? null;

  function seekTo(ms: number) {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = ms / 1000;
    el.play().catch(() => {
      // autoplay bloqueado depois de seek programático é OK — user só dá play manual.
    });
  }

  async function handleRetry() {
    if (!id) return;
    setRetrying(true);
    setRetryError(null);
    try {
      await api.retryVideo(id);
      await reload();
    } catch (err) {
      setRetryError(err instanceof Error ? err.message : String(err));
    } finally {
      setRetrying(false);
    }
  }

  async function handleCancel() {
    if (!id) return;
    if (!window.confirm('Parar o processamento deste vídeo?')) return;
    setCancelling(true);
    setCancelError(null);
    try {
      await api.cancelVideo(id);
      // Pipeline detecta entre stages — pode levar alguns segundos pra status
      // virar failed. O polling de 2s no useInterval pega a mudança sozinho.
      await reload();
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : String(err));
    } finally {
      setCancelling(false);
    }
  }

  const canPlay = data.status === 'done';

  return (
    <div className="space-y-8">
      <Link
        to="/"
        className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Biblioteca
      </Link>

      <header>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="break-all text-2xl font-semibold tracking-tight">
              {data.file_name}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {formatDuration(data.duration_s)} · processado em{' '}
              {formatDate(data.processed_at)}
              {data.original_lang && (
                <>
                  {' · '}
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-mono text-slate-600">
                    {data.original_lang}
                  </span>
                </>
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <StatusBadge status={data.status} />
            {active && (
              <button
                type="button"
                onClick={handleCancel}
                disabled={cancelling}
                className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 bg-white px-3 py-1.5 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60"
                title="Parar processamento"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                {cancelling ? 'Parando…' : 'Parar'}
              </button>
            )}
          </div>
        </div>
        {cancelError && (
          <p className="mt-2 rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">
            Não consegui parar: {cancelError}
          </p>
        )}
      </header>

      {canPlay && (
        <section className="overflow-hidden rounded-lg border border-slate-200 bg-black">
          <video
            ref={videoRef}
            src={api.streamUrl(id)}
            controls
            preload="metadata"
            className="h-auto max-h-[70vh] w-full"
          />
        </section>
      )}

      {data.status === 'failed' && (
        <section className="rounded-lg border border-rose-200 bg-rose-50 p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold text-rose-900">
                Processamento falhou
              </h2>
              {data.error && (
                <p className="mt-1 break-words text-sm text-rose-800">{data.error}</p>
              )}
              <p className="mt-2 text-xs text-rose-700">
                O pipeline é idempotente — stages já concluídas são puladas e só o
                que faltou roda de novo.
              </p>
              {retryError && (
                <p className="mt-2 text-sm text-rose-900">
                  Erro ao re-enfileirar: {retryError}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={handleRetry}
              disabled={retrying}
              className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RotateCw
                className={['h-4 w-4', retrying ? 'animate-spin' : ''].join(' ')}
              />
              {retrying ? 'Re-enfileirando…' : 'Tentar de novo'}
            </button>
          </div>
        </section>
      )}

      {(data.summary.pt_br || data.summary.en_us || structured) && (
        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              Resumo
            </h2>
            <LangToggle value={summaryLang} onChange={setSummaryLang} />
          </div>
          {summaryText ? (
            <p className="mt-3 text-slate-800">{summaryText}</p>
          ) : (
            <p className="mt-3 text-sm text-slate-400">—</p>
          )}
        </section>
      )}

      <StructuredSummarySection structured={structured} lang={summaryLang} />

      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            Transcrição
          </h2>
          <div className="flex gap-1">
            {(['pt', 'en', 'original'] as const).map((l) => (
              <button
                key={l}
                onClick={() => setTranscriptLang(l)}
                className={[
                  'rounded-md px-2.5 py-1 text-xs font-medium',
                  transcriptLang === l
                    ? 'bg-indigo-100 text-indigo-700'
                    : 'text-slate-600 hover:bg-slate-100',
                ].join(' ')}
              >
                {TRANSCRIPT_LANG_LABEL[l]}
              </button>
            ))}
          </div>
        </div>
        <pre className="max-h-80 overflow-auto px-5 py-4 text-sm leading-relaxed whitespace-pre-wrap">
          {pickTranscript(data, transcriptLang) || '—'}
        </pre>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            Chunks ({chunksForLang.length})
          </h2>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono uppercase text-slate-600">
            {chunkLang}
          </span>
        </div>
        {chunksForLang.length > 0 ? (
          <ul className="max-h-[480px] divide-y divide-slate-100 overflow-y-auto">
            {chunksForLang.map((c) => {
              const isActive = activeChunkId === c.id;
              return (
                <ChunkRow
                  key={c.id}
                  chunk={c}
                  isActive={isActive}
                  canSeek={canPlay}
                  onSeek={() => seekTo(c.start_ms)}
                />
              );
            })}
          </ul>
        ) : (
          <p className="px-5 py-4 text-sm text-slate-500">Sem chunks ainda.</p>
        )}
      </section>
    </div>
  );
}

function ChunkRow({
  chunk,
  isActive,
  canSeek,
  onSeek,
}: {
  chunk: VideoFull['chunks'][number];
  isActive: boolean;
  canSeek: boolean;
  onSeek: () => void;
}) {
  const liRef = useRef<HTMLLIElement>(null);

  // Quando vira ativo, traz pra viewport. `nearest` não rola se já tá visível.
  useEffect(() => {
    if (!isActive) return;
    liRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [isActive]);

  const base = 'group w-full px-5 py-3 text-left transition-colors';
  const bg = isActive ? 'bg-indigo-50' : 'hover:bg-slate-50';

  return (
    <li ref={liRef} className={isActive ? 'bg-indigo-50' : ''}>
      <button
        type="button"
        onClick={onSeek}
        disabled={!canSeek}
        className={[base, bg, 'disabled:cursor-default disabled:hover:bg-transparent'].join(' ')}
        title={canSeek ? 'Pular pra este trecho no vídeo' : undefined}
      >
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span
            className={[
              'font-mono',
              isActive ? 'font-semibold text-indigo-700' : 'group-hover:text-indigo-700',
            ].join(' ')}
          >
            {formatTimestamp(chunk.start_ms)}
          </span>
          <span>→</span>
          <span className="font-mono">{formatTimestamp(chunk.end_ms)}</span>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] uppercase">
            {chunk.language}
          </span>
        </div>
        <p className="mt-1 text-sm text-slate-800">{chunk.text}</p>
      </button>
    </li>
  );
}

function LangToggle({
  value,
  onChange,
}: {
  value: SummaryLang;
  onChange: (v: SummaryLang) => void;
}) {
  return (
    <div className="flex gap-1">
      {(['pt', 'en'] as const).map((l) => (
        <button
          key={l}
          onClick={() => onChange(l)}
          className={[
            'rounded-md px-2.5 py-1 text-xs font-medium',
            value === l
              ? 'bg-indigo-100 text-indigo-700'
              : 'text-slate-600 hover:bg-slate-100',
          ].join(' ')}
        >
          {l === 'pt' ? 'Português' : 'English'}
        </button>
      ))}
    </div>
  );
}

function pickTranscript(v: VideoFull, lang: ChunkLanguage): string {
  switch (lang) {
    case 'pt':
      return v.transcripts.pt_br;
    case 'en':
      return v.transcripts.en_us;
    case 'original':
      return v.transcripts.original;
  }
}

function pickSummary(v: VideoFull, lang: SummaryLang): string {
  return (lang === 'pt' ? v.summary.pt_br : v.summary.en_us) ?? '';
}

function pickStructured(v: VideoFull, lang: SummaryLang): StructuredSummary | null {
  return lang === 'pt' ? v.structured_summary.pt_br : v.structured_summary.en_us;
}

function StructuredSummarySection({
  structured,
  lang,
}: {
  structured: StructuredSummary | null;
  lang: SummaryLang;
}) {
  if (!structured) return null;

  const { topics, key_insights, decisions, action_items } = structured;

  const labels =
    lang === 'pt'
      ? { topics: 'Tópicos', insights: 'Insights', decisions: 'Decisões', actions: 'Ações' }
      : { topics: 'Topics', insights: 'Insights', decisions: 'Decisions', actions: 'Actions' };

  const cards = [
    { label: labels.topics, items: topics, icon: Tag },
    { label: labels.insights, items: key_insights, icon: Lightbulb },
    { label: labels.decisions, items: decisions, icon: CheckCircle2 },
    { label: labels.actions, items: action_items, icon: ListTodo },
  ] as const;

  return (
    <section className="grid gap-4 sm:grid-cols-2">
      {cards.map(({ label, items, icon: Icon }) => (
        <div key={label} className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2">
            <Icon className="h-4 w-4 text-indigo-600" />
            <h3 className="text-sm font-semibold text-slate-900">{label}</h3>
          </div>
          {items.length > 0 ? (
            <ul className="mt-3 list-inside list-disc space-y-1 text-sm text-slate-700">
              {items.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-slate-400">—</p>
          )}
        </div>
      ))}
    </section>
  );
}
