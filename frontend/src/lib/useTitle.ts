import { useEffect } from 'react';

/** Names the browser tab after the screen, so several open tabs can be told apart. */
export function useTitle(title: string | undefined) {
  useEffect(() => {
    if (title) document.title = `${title} · Project Management System`;
  }, [title]);
}
