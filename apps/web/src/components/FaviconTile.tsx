import { hostname, siteLetter } from '../lib/url.js';

/** Tints of docs/DESIGN.md: each a soft background with a readable ink (≥ 4.5:1). */
const TINTS = [
  'bg-accent-soft text-accent-ink',
  'bg-amber-soft text-amber-ink',
  'bg-warn-soft text-warn-ink',
  'bg-ai-soft text-ai-ink',
  'bg-info-soft text-info-ink',
  'bg-surface-muted text-fg-secondary',
] as const;

/** The same site always gets the same tint. */
export function tintFor(url: string): string {
  const host = hostname(url);
  let hash = 0;
  for (const char of host) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return TINTS[hash % TINTS.length] ?? TINTS[0];
}

/**
 * A site's favicon on a tinted tile, or its first letter when there is none (docs/DESIGN.md).
 * Decorative: the link's title names it.
 */
export function FaviconTile({
  url,
  faviconUrl,
  title,
  size = 'md',
}: {
  url: string;
  faviconUrl: string | null;
  /** Gives the letter for an IP address, which has no site name. */
  title?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const box =
    size === 'sm'
      ? 'size-7 rounded-[0.5rem] text-xs'
      : size === 'lg'
        ? 'size-9 rounded-[0.625rem] text-sm'
        : 'size-8 rounded-[0.5625rem] text-sm';
  return (
    <span
      aria-hidden="true"
      // A light tile behind real icons in dark mode: many are black and would vanish otherwise.
      className={`flex shrink-0 items-center justify-center font-semibold uppercase ${box} ${tintFor(url)} ${
        faviconUrl ? 'dark:bg-fg/85' : ''
      }`}
    >
      {faviconUrl ? (
        <img src={faviconUrl} alt="" draggable={false} loading="lazy" className="size-4" />
      ) : (
        siteLetter(url, title)
      )}
    </span>
  );
}
