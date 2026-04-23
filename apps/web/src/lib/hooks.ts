import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * useAsync: carrega dados com estado {data, error, loading, reloading} e `reload()`.
 *
 * Reexecuta automaticamente quando `deps` muda. `loading` só é true no fetch
 * inicial (ou quando `deps` mudam e resetam o estado) — refetches disparados
 * por `reload()` setam `reloading=true` e mantêm `data` estável, pra UIs de
 * polling não piscarem trocando conteúdo por um spinner.
 */
export function useAsync<T>(
  fn: () => Promise<T>,
  deps: ReadonlyArray<unknown> = [],
): {
  data: T | null;
  error: Error | null;
  loading: boolean;
  reloading: boolean;
  reload: () => void;
} {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloading, setReloading] = useState(false);
  const [tick, setTick] = useState(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Dep-change (inclui mount inicial com tick=0): loading=true, zera data.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);
    fn()
      .then((v) => {
        if (!mounted.current || cancelled) return;
        setData(v);
      })
      .catch((e: unknown) => {
        if (!mounted.current || cancelled) return;
        setError(e instanceof Error ? e : new Error(String(e)));
      })
      .finally(() => {
        if (!mounted.current || cancelled) return;
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  // Reload-only (tick > 0): mantém `data` e `loading=false`, só sinaliza via
  // `reloading`. Evita flicker em telas que fazem polling.
  useEffect(() => {
    if (tick === 0) return;
    let cancelled = false;
    setReloading(true);
    fn()
      .then((v) => {
        if (!mounted.current || cancelled) return;
        setData(v);
        setError(null);
      })
      .catch((e: unknown) => {
        if (!mounted.current || cancelled) return;
        setError(e instanceof Error ? e : new Error(String(e)));
      })
      .finally(() => {
        if (!mounted.current || cancelled) return;
        setReloading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reloading, reload };
}

/** Dispara `fn` a cada `intervalMs`. Para se `enabled` for false. */
export function useInterval(fn: () => void, intervalMs: number, enabled = true): void {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    if (!enabled) return;
    const handle = window.setInterval(() => fnRef.current(), intervalMs);
    return () => window.clearInterval(handle);
  }, [intervalMs, enabled]);
}
