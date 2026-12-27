import { useEffect } from 'react';
import { api } from '../api/client.js';

/** How often a page that could not reach the server asks again. */
export const REACHABLE_RETRY_MS = 5_000;

/**
 * While `active`, asks the server every few seconds (and right when the device is back online)
 * whether it answers; once it does, calls `onBack` – once. For the "server not reachable" page,
 * which promises to carry on by itself.
 */
export function useRetryWhenReachable(active: boolean, onBack: () => void): void {
  useEffect(() => {
    if (!active) return;
    let done = false;
    let running = false;
    const check = () => {
      if (done || running) return;
      running = true;
      api.GET('/health').then(
        ({ response }) => {
          running = false;
          if (!response.ok || done) return;
          done = true;
          onBack();
        },
        () => {
          // Still unreachable: the next tick asks again.
          running = false;
        },
      );
    };
    const timer = window.setInterval(check, REACHABLE_RETRY_MS);
    window.addEventListener('online', check);
    return () => {
      done = true;
      window.clearInterval(timer);
      window.removeEventListener('online', check);
    };
  }, [active, onBack]);
}
