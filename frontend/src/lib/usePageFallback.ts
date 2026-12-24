import { useEffect, useRef } from 'react';

import { ApiError } from '../api/client';

/**
 * The API answers 404 for a page past the end, which happens after removing the last row of the
 * last page or following an old link. Step back instead of showing "not found". Returns true while
 * doing so.
 */
export function usePageFallback(error: unknown, page: number, goTo: (page: number) => void): boolean {
  const past = page > 1 && error instanceof ApiError && error.status === 404;
  const cameFrom = useRef(0);
  useEffect(() => {
    if (!past) return;
    // One step covers "I just removed the last row"; anything further off is an old link.
    const alreadyStepped = cameFrom.current === page + 1;
    cameFrom.current = page;
    goTo(alreadyStepped ? 1 : page - 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [past, page]);
  return past;
}
