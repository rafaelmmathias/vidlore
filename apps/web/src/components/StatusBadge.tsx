import type { VideoStatus } from '@vidlore/shared';

const dots: Record<VideoStatus, { color: string; pulse: boolean }> = {
  queued:     { color: 'var(--color-text-dim)',  pulse: false },
  processing: { color: 'var(--color-amber)',     pulse: true },
  done:       { color: 'var(--color-emerald)',   pulse: false },
  failed:     { color: 'var(--color-rose)',      pulse: false },
};

const labels: Record<VideoStatus, string> = {
  queued:     'Na fila',
  processing: 'Processando',
  done:       'Pronto',
  failed:     'Falhou',
};

const textColors: Record<VideoStatus, string> = {
  queued:     'var(--color-text-muted)',
  processing: 'var(--color-amber)',
  done:       'var(--color-emerald)',
  failed:     'var(--color-rose)',
};

export function StatusBadge({ status }: { status: VideoStatus }) {
  const { color, pulse } = dots[status];
  return (
    <span
      className="inline-flex items-center gap-1.5"
      style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: textColors[status] }}
    >
      <span
        className={pulse ? 'animate-pulse' : ''}
        style={{
          display: 'inline-block',
          width: '6px',
          height: '6px',
          borderRadius: '50%',
          background: color,
          flexShrink: 0,
        }}
      />
      {labels[status]}
    </span>
  );
}
