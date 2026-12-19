import { healthResponseSchema } from '@hort/shared';
import { useEffect, useState } from 'react';
import { isDesktop } from './desktop.js';

/**
 * Before the server has answered: the page's own address in a browser. The desktop and iPhone
 * app show the interface from hort://localhost, which works nowhere else, so they wait.
 */
const fallback = () => (isDesktop ? '' : window.location.origin);

let pending: Promise<string> | null = null;

/**
 * The address this Hort is reached at, for links Hort hands out (invites, shares) and addresses
 * it shows (OPDS, Floccus, MCP): the server's `PUBLIC_URL`, else the address the app talks to.
 */
export function serverOrigin(): Promise<string> {
  pending ??= fetch('/api/health', { headers: { accept: 'application/json' } })
    .then(async (response) => healthResponseSchema.parse(await response.json()).origin)
    .catch((error: unknown) => {
      pending = null; // Ask again next time; the server may be back.
      console.warn('Server address unknown, using the page address', error);
      return fallback();
    });
  return pending;
}

/** {@link serverOrigin} for rendering; empty in the apps until the server has answered. */
export function useServerOrigin(): string {
  const [origin, setOrigin] = useState(fallback);
  useEffect(() => {
    let current = true;
    void serverOrigin().then((value) => {
      if (current && value !== '') setOrigin(value);
    });
    return () => {
      current = false;
    };
  }, []);
  return origin;
}

/** Forgets the cached address (tests; switching servers reloads the page anyway). */
export function resetServerOrigin(): void {
  pending = null;
}
