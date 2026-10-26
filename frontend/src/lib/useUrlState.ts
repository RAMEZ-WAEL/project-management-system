import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';

/**
 * Filter/sort/page state kept in the URL so views are shareable and survive reloads.
 * Changing any key other than `page` resets pagination.
 */
export function useUrlState<K extends string>(keys: readonly K[]) {
  const [params, setParams] = useSearchParams();

  const state = useMemo(() => {
    const out = {} as Record<K, string>;
    for (const k of keys) out[k] = params.get(k) ?? '';
    return out;
  }, [params, keys]);

  const set = useCallback(
    (patch: Partial<Record<K, string | string[]>>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch) as [K, string | string[] | undefined][]) {
            next.delete(k);
            if (Array.isArray(v)) v.forEach((x) => next.append(k, x));
            else if (v) next.set(k, v);
          }
          if (!('page' in patch)) next.delete('page');
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  return [state, set] as const;
}
