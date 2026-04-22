import { useState } from 'react';
import { Link } from 'react-router';
import { Play, RefreshCw, Trash2 } from 'lucide-react';
import type { VideoSummary } from '@vidlore/shared';
import { api, ApiError } from '../lib/api';
import { useAsync, useInterval } from '../lib/hooks';
import { formatBytes, formatDate, formatDuration } from '../lib/format';
import { StatusBadge } from '../components/StatusBadge';

export function Dashboard() {
  const videos = useAsync(() => api.listVideos(), []);
  const pending = useAsync(() => api.listPending(), []);

  const [selected, setSelected] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Repolling enquanto houver vídeo em `queued` ou `processing`.
  const hasActiveJob = (videos.data ?? []).some(
    (v) => v.status === 'queued' || v.status === 'processing',
  );
  useInterval(
    () => {
      videos.reload();
    },
    2000,
    hasActiveJob,
  );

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
          : err instanceof Error
            ? err.message
            : String(err);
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
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Biblioteca</h1>
          <p className="mt-1 text-sm text-slate-600">
            Processe e consulte vídeos indexados.
          </p>
        </div>
        <button
          onClick={() => {
            videos.reload();
            pending.reload();
          }}
          className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" />
          Atualizar
        </button>
      </header>

      {/* Processar novo vídeo */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-slate-900">Processar vídeo</h2>
        <p className="mt-1 text-sm text-slate-600">
          Vídeos pendentes (encontrados em <code>storage/videos/</code> e ainda não indexados).
        </p>

        {pending.loading ? (
          <p className="mt-4 text-sm text-slate-500">Carregando...</p>
        ) : pending.error ? (
          <p className="mt-4 rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">
            Erro ao listar pendentes: {pending.error.message}
          </p>
        ) : pending.data && pending.data.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <select
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
              className="min-w-72 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="">Selecione um arquivo...</option>
              {pending.data.map((f) => (
                <option key={f.file_name} value={f.file_name}>
                  {f.file_name} · {formatBytes(f.size_bytes)}
                </option>
              ))}
            </select>
            <button
              onClick={handleProcess}
              disabled={!selected || submitting}
              className="inline-flex items-center gap-2 rounded-md bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              {submitting ? 'Enviando...' : 'Processar'}
            </button>
          </div>
        ) : (
          <p className="mt-4 text-sm text-slate-500">
            Nenhum vídeo pendente em <code>storage/videos/</code>.
          </p>
        )}

        {submitError && (
          <p className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {submitError}
          </p>
        )}
      </section>

      {/* Biblioteca */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">Vídeos indexados</h2>
        </div>

        {videos.loading ? (
          <p className="px-5 py-6 text-sm text-slate-500">Carregando...</p>
        ) : videos.error ? (
          <p className="px-5 py-6 text-sm text-rose-700">
            Erro ao carregar: {videos.error.message}
          </p>
        ) : videos.data && videos.data.length > 0 ? (
          <VideosTable videos={videos.data} onDelete={handleDelete} />
        ) : (
          <p className="px-5 py-6 text-sm text-slate-500">
            Nenhum vídeo indexado ainda.
          </p>
        )}
      </section>
    </div>
  );
}

function VideosTable({
  videos,
  onDelete,
}: {
  videos: VideoSummary[];
  onDelete: (id: string) => void;
}) {
  return (
    <table className="w-full text-sm">
      <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wider text-slate-500">
        <tr>
          <th className="px-5 py-2.5">Arquivo</th>
          <th className="px-5 py-2.5">Duração</th>
          <th className="px-5 py-2.5">Status</th>
          <th className="px-5 py-2.5">Progresso</th>
          <th className="px-5 py-2.5">Processado em</th>
          <th className="px-5 py-2.5" />
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {videos.map((v) => (
          <tr key={v.id} className="hover:bg-slate-50">
            <td className="px-5 py-3">
              <Link
                to={`/videos/${v.id}`}
                className="font-medium text-slate-900 hover:text-indigo-700"
              >
                {v.file_name}
              </Link>
              {(v.summary.pt_br || v.summary.en_us) && (
                <p className="mt-1 line-clamp-1 text-xs text-slate-500">
                  {v.summary.pt_br ?? v.summary.en_us}
                </p>
              )}
            </td>
            <td className="px-5 py-3 text-slate-600">{formatDuration(v.duration_s)}</td>
            <td className="px-5 py-3">
              <StatusBadge status={v.status} />
              {v.status === 'failed' && v.error && (
                <p className="mt-1 text-xs text-rose-700">{v.error}</p>
              )}
            </td>
            <td className="px-5 py-3">
              <ProgressBar value={v.progress} stage={v.stage} />
            </td>
            <td className="px-5 py-3 text-slate-600">{formatDate(v.processed_at)}</td>
            <td className="px-5 py-3 text-right">
              <button
                onClick={() => onDelete(v.id)}
                className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                aria-label="Remover"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ProgressBar({
  value,
  stage,
}: {
  value: number;
  stage: VideoSummary['stage'];
}) {
  return (
    <div className="w-40">
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
        <div
          className="h-full bg-indigo-500 transition-all"
          style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
        />
      </div>
      <div className="mt-1 text-xs text-slate-500">
        {value}%
        {stage && <span className="ml-1 text-slate-400">· {stage}</span>}
      </div>
    </div>
  );
}
