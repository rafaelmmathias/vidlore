import { useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Lightbulb,
  ListTodo,
  RotateCw,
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
  const { data, error, loading, reload } = useAsync(() => api.getVideo(id!), [id]);
  const [transcriptLang, setTranscriptLang] = useState<ChunkLanguage>('pt');
  const [summaryLang, setSummaryLang] = useState<SummaryLang>('pt');
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const active = data?.status === 'queued' || data?.status === 'processing';
  useInterval(() => reload(), 2000, active);

  if (!id) return null;
  if (loading) return <p className="text-slate-500">Carregando...</p>;
  if (error) return <p className="text-rose-700">Erro: {error.message}</p>;
  if (!data) return <p className="text-slate-500">Vídeo não encontrado.</p>;

  const summaryText = pickSummary(data, summaryLang);
  const structured = pickStructured(data, summaryLang);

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
          <StatusBadge status={data.status} />
        </div>
      </header>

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
        <div className="border-b border-slate-200 px-5 py-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            Chunks ({data.chunks.length})
          </h2>
        </div>
        {data.chunks.length > 0 ? (
          <ul className="divide-y divide-slate-100">
            {data.chunks.map((c) => (
              <li key={c.id} className="px-5 py-3">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono">{formatTimestamp(c.start_ms)}</span>
                  <span>→</span>
                  <span className="font-mono">{formatTimestamp(c.end_ms)}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] uppercase">
                    {c.language}
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-800">{c.text}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-4 text-sm text-slate-500">Sem chunks ainda.</p>
        )}
      </section>
    </div>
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
