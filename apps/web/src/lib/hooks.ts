import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * useAsync: carrega dados com estado {data, error, loading} e `reload()`.
 * Reexecuta quando `deps` mudar.
 */
export function useAsync<T>(
  fn: () => Promise<T>,
  deps: ReadonlyArray<unknown> = [],
): { data: T | null; error: Error | null; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    setLoading(true);
    setError(null);
    fn()
      .then((v) => {
        if (mounted.current) setData(v);
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(e instanceof Error ? e : new Error(String(e)));
      })
      .finally(() => {
        if (mounted.current) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload };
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
