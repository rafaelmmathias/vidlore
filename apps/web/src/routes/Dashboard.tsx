import { useState } from 'react';
import { Link } from 'react-router';
import { Play, RefreshCw, Trash2 } from 'lucide-react';
import type { PipelineStage, VideoSummary } from '@vidlore/shared';
import { api, ApiError } from '../lib/api';
import { useAsync, useInterval } from '../lib/hooks';
import { formatBytes, formatDate, formatDuration } from '../lib/format';
import { StatusBadge } from '../components/StatusBadge';

const STAGES: PipelineStage[] = ['audio', 'transcribe', 'translate', 'chunk', 'embed', 'summarize'];

export function Dashboard() {
  const videos = useAsync(() => api.listVideos(), []);
  const pending = useAsync(() => api.listPending(), []);

  const [selected, setSelected] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const hasActiveJob = (videos.data ?? []).some(
    (v) => v.status === 'queued' || v.status === 'processing',
  );
  useInterval(() => { videos.reload(); }, 2000, hasActiveJob);

  async function handleProcess() {
    if (!selected) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await api.processVideo({ file_name: selected });
      setSelected('');
      pending.reload();
      videos.reload();
    } catch (err) {
      const message =
        err instanceof ApiError
          ? `${err.message}${err.body ? `: ${JSON.stringify(err.body)}` : ''}`
          : err instanceof Error ? err.message : String(err);
      setSubmitError(message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm('Remover este vídeo do índice?')) return;
    await api.deleteVideo(id);
    videos.reload();
    pending.reload();
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <header className="flex items-center justify-between">
        <div>
          <h1
            className="text-3xl font-bold"
            style={{ fontFamily: 'var(--font-display)', color: 'var(--color-text)' }}
          >
            Biblioteca
          </h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--color-text-muted)' }}>
            Processe e consulte vídeos indexados.
          </p>
        </div>
        <button
          onClick={() => { videos.reload(); pending.reload(); }}
          className="inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors"
          style={{
            background: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            color: 'var(--color-text-muted)',
          }}
          onMouseEnter={e => (e.currentTarget.style.color = 'var(--color-text)')}
          onMouseLeave={e => (e.currentTarget.style.color = 'var(--color-text-muted)')}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Atualizar
        </button>
      </header>

      {/* Processar novo vídeo */}
      <section
        className="rounded-lg"
        style={{
          background: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderTop: '2px solid var(--color-amber)',
        }}
      >
        <div className="px-5 pt-5 pb-4">
          <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
            Processar vídeo
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--color-text-muted)' }}>
            Vídeos em{' '}
            <code style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-amber)', fontSize: '11px' }}>
              storage/videos/
            </code>{' '}
            ainda não indexados.
          </p>
        </div>

        <div style={{ height: '1px', background: 'var(--color-border-subtle)', margin: '0 20px' }} />

        <div className="px-5 py-4">
          {pending.loading ? (
            <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>Carregando…</p>
          ) : pending.error ? (
            <p className="rounded-md px-3 py-2 text-sm" style={{ background: 'var(--color-rose-muted)', color: 'var(--color-rose)' }}>
              Erro: {pending.error.message}
            </p>
          ) : pending.data && pending.data.length > 0 ? (
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
                className="min-w-72 rounded-md px-3 py-2 text-sm focus:outline-none"
                style={{
                  background: 'var(--color-surface-hi)',
                  border: '1px solid var(--color-border)',
                  color: selected ? 'var(--color-text)' : 'var(--color-text-muted)',
                  fontFamily: selected ? 'var(--font-mono)' : undefined,
                  fontSize: selected ? '12px' : undefined,
                }}
              >
                <option value="">Selecione um arquivo…</option>
                {pending.data.map((f) => (
                  <option key={f.file_name} value={f.file_name}>
                    {f.file_name} · {formatBytes(f.size_bytes)}
                  </option>
                ))}
              </select>
              <button
                onClick={handleProcess}
                disabled={!selected || submitting}
                className="inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-40"
                style={{ background: 'var(--color-amber)', color: '#0a0a0c' }}
                onMouseEnter={e => { if (selected && !submitting) e.currentTarget.style.filter = 'brightness(0.88)'; }}
                onMouseLeave={e => { e.currentTarget.style.filter = ''; }}
              >
                <Play className="h-3.5 w-3.5" />
                {submitting ? 'Enviando…' : 'Processar'}
              </button>
            </div>
          ) : (
            <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>
              Nenhum vídeo pendente.
            </p>
          )}

          {submitError && (
            <p className="mt-3 rounded-md px-3 py-2 text-sm" style={{ background: 'var(--color-rose-muted)', color: 'var(--color-rose)' }}>
              {submitError}
            </p>
          )}
        </div>
      </section>

      {/* Biblioteca */}
      <section
        className="rounded-lg overflow-hidden"
        style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
      >
        <div
          className="flex items-center justify-between px-5 py-3.5"
          style={{ borderBottom: '1px solid var(--color-border)' }}
        >
          <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
            Vídeos indexados
          </h2>
          {videos.data && (
            <span className="text-xs" style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-text-muted)' }}>
              {videos.data.length}
            </span>
          )}
        </div>

        {videos.loading && !videos.data ? (
          <p className="px-5 py-6 text-sm" style={{ color: 'var(--color-text-muted)' }}>Carregando…</p>
        ) : videos.error ? (
          <p className="px-5 py-6 text-sm" style={{ color: 'var(--color-rose)' }}>
            Erro: {videos.error.message}
          </p>
        ) : videos.data && videos.data.length > 0 ? (
          <VideosTable videos={videos.data} onDelete={handleDelete} />
        ) : (
          <p className="px-5 py-8 text-center text-sm" style={{ color: 'var(--color-text-muted)' }}>
            Nenhum vídeo indexado ainda.
          </p>
        )}
      </section>
    </div>
  );
}

function VideosTable({ videos, onDelete }: { videos: VideoSummary[]; onDelete: (id: string) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr style={{ background: 'var(--color-surface-hi)' }}>
            {['Arquivo', 'Duração', 'Status', 'Progresso', 'Processado em', ''].map((h) => (
              <th
                key={h}
                className="px-5 py-2.5 text-left"
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '10px',
                  textTransform: 'uppercase',
                  letterSpacing: '0.1em',
                  color: 'var(--color-text-muted)',
                  fontWeight: 500,
                }}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {videos.map((v) => (
            <VideoRow key={v.id} video={v} onDelete={onDelete} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function VideoRow({ video: v, onDelete }: { video: VideoSummary; onDelete: (id: string) => void }) {
  return (
    <tr
      className="group transition-colors"
      style={{ borderTop: '1px solid var(--color-border-subtle)' }}
      onMouseEnter={e => (e.currentTarget.style.background = 'var(--color-surface-hi)')}
      onMouseLeave={e => (e.currentTarget.style.background = '')}
    >
      <td className="px-5 py-3 max-w-xs">
        <Link
          to={`/videos/${v.id}`}
          className="font-medium transition-colors"
          style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--color-text)' }}
          onMouseEnter={e => (e.currentTarget.style.color = 'var(--color-amber)')}
          onMouseLeave={e => (e.currentTarget.style.color = 'var(--color-text)')}
        >
          {v.file_name}
        </Link>
        {(v.summary.pt_br || v.summary.en_us) && (
          <p className="mt-0.5 line-clamp-1 text-xs" style={{ color: 'var(--color-text-muted)' }}>
            {v.summary.pt_br ?? v.summary.en_us}
          </p>
        )}
      </td>
      <td className="px-5 py-3 whitespace-nowrap" style={{ fontFamily: 'var(--font-mono)', fontSize: '12px', color: 'var(--color-text-muted)' }}>
        {formatDuration(v.duration_s)}
      </td>
      <td className="px-5 py-3">
        <StatusBadge status={v.status} />
        {v.status === 'failed' && v.error && (
          <p className="mt-0.5 line-clamp-1 text-xs" style={{ color: 'var(--color-rose)' }}>
            {v.error}
          </p>
        )}
      </td>
      <td className="px-5 py-3">
        <PipelineProgress value={v.progress} stage={v.stage} status={v.status} />
      </td>
      <td className="px-5 py-3 whitespace-nowrap" style={{ fontFamily: 'var(--font-mono)', fontSize: '12px', color: 'var(--color-text-muted)' }}>
        {formatDate(v.processed_at)}
      </td>
      <td className="px-5 py-3 text-right">
        <button
          onClick={() => onDelete(v.id)}
          className="rounded p-1.5 transition-colors"
          style={{ color: 'var(--color-text-dim)' }}
          onMouseEnter={e => (e.currentTarget.style.color = 'var(--color-rose)')}
          onMouseLeave={e => (e.currentTarget.style.color = 'var(--color-text-dim)')}
          aria-label="Remover"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </td>
    </tr>
  );
}

function PipelineProgress({
  value,
  stage,
  status,
}: {
  value: number;
  stage: VideoSummary['stage'];
  status: VideoSummary['status'];
}) {
  const pct = Math.min(100, Math.max(0, value));

  if (status === 'done') {
    return (
      <div className="flex items-center gap-1.5">
        <div className="h-1 w-24 overflow-hidden rounded-full" style={{ background: 'var(--color-border)' }}>
          <div className="h-full w-full rounded-full" style={{ background: 'var(--color-emerald)' }} />
        </div>
        <span className="text-xs" style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-emerald)' }}>
          100%
        </span>
      </div>
    );
  }

  if (status === 'failed') {
    return <span className="text-xs" style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-rose)' }}>—</span>;
  }

  if (status === 'queued') {
    return <span className="text-xs" style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-text-dim)' }}>aguardando</span>;
  }

  return (
    <div className="w-44 space-y-1.5">
      <div className="flex items-center gap-1.5">
        <div className="h-1 flex-1 overflow-hidden rounded-full" style={{ background: 'var(--color-border)' }}>
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${pct}%`,
              background: 'var(--color-amber)',
              boxShadow: '0 0 6px var(--color-amber)',
            }}
          />
        </div>
        <span className="w-8 text-right text-xs" style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-text-muted)' }}>
          {pct}%
        </span>
      </div>
      <div className="flex gap-0.5">
        {STAGES.map((s) => {
          const stageIdx = STAGES.indexOf(s);
          const activeIdx = stage ? STAGES.indexOf(stage) : -1;
          const isDone = activeIdx > stageIdx;
          const isActive = stage === s;
          return (
            <div
              key={s}
              title={s}
              className="h-1 flex-1 rounded-sm transition-colors"
              style={{
                background: isDone ? 'var(--color-emerald)' : isActive ? 'var(--color-amber)' : 'var(--color-border)',
              }}
            />
          );
        })}
      </div>
      {stage && (
        <p className="text-[10px]" style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-text-dim)' }}>
          {stage}
        </p>
      )}
    </div>
  );
}
