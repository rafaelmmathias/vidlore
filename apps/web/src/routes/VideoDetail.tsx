import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, CheckCircle2, Lightbulb, ListTodo, Tag } from 'lucide-react';
import type { ChunkLanguage, VideoFull } from '@vidlore/shared';
import { api } from '../lib/api';
import { useAsync, useInterval } from '../lib/hooks';
import { formatDate, formatDuration, formatTimestamp } from '../lib/format';
import { StatusBadge } from '../components/StatusBadge';

const LANG_LABEL: Record<ChunkLanguage, string> = {
  pt: 'Português',
  en: 'English',
  original: 'Original',
};

export function VideoDetail() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading, reload } = useAsync(() => api.getVideo(id!), [id]);
  const [lang, setLang] = useState<ChunkLanguage>('pt');

  // Se ainda estiver processando, faz polling.
  const active = data?.status === 'queued' || data?.status === 'processing';
  useInterval(() => reload(), 2000, active);

  if (!id) return null;
  if (loading) return <p className="text-slate-500">Carregando...</p>;
  if (error) return <p className="text-rose-700">Erro: {error.message}</p>;
  if (!data) return <p className="text-slate-500">Vídeo não encontrado.</p>;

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
            </p>
          </div>
          <StatusBadge status={data.status} />
        </div>
      </header>

      {data.summary && (
        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            Resumo
          </h2>
          <p className="mt-2 text-slate-800">{data.summary}</p>
        </section>
      )}

      <StructuredSummarySection data={data} />

      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            Transcrição
          </h2>
          <div className="flex gap-1">
            {(['pt', 'en', 'original'] as const).map((l) => (
              <button
                key={l}
                onClick={() => setLang(l)}
                className={[
                  'rounded-md px-2.5 py-1 text-xs font-medium',
                  lang === l
                    ? 'bg-indigo-100 text-indigo-700'
                    : 'text-slate-600 hover:bg-slate-100',
                ].join(' ')}
              >
                {LANG_LABEL[l]}
              </button>
            ))}
          </div>
        </div>
        <pre className="max-h-80 overflow-auto px-5 py-4 text-sm leading-relaxed whitespace-pre-wrap">
          {pickTranscript(data, lang) || '—'}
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

function StructuredSummarySection({ data }: { data: VideoFull }) {
  const { topics, key_insights, decisions, action_items } = data.structured_summary;
  const cards = [
    { label: 'Tópicos', items: topics, icon: Tag },
    { label: 'Insights', items: key_insights, icon: Lightbulb },
    { label: 'Decisões', items: decisions, icon: CheckCircle2 },
    { label: 'Ações', items: action_items, icon: ListTodo },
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
