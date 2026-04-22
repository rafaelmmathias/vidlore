import type { VideoStatus } from '@vidlore/shared';

const styles: Record<VideoStatus, string> = {
  queued: 'bg-slate-100 text-slate-700',
  processing: 'bg-indigo-100 text-indigo-700',
  done: 'bg-emerald-100 text-emerald-700',
  failed: 'bg-rose-100 text-rose-700',
};

const labels: Record<VideoStatus, string> = {
  queued: 'Na fila',
  processing: 'Processando',
  done: 'Pronto',
  failed: 'Falhou',
};

export function StatusBadge({ status }: { status: VideoStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      {labels[status]}
    </span>
  );
}
