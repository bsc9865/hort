import { httpUrlSchema } from '@hort/shared';

/** Adds `https://` when the user typed a bare domain like `example.org/page`. */
export function withScheme(input: string): string {
  const value = input.trim();
  if (value === '' || /^[a-z][a-z0-9+.-]*:/i.test(value)) return value;
  return `https://${value.replace(/^\/+/, '')}`;
}

/** The input as a valid http(s) URL, or null. */
export function toHttpUrl(input: string): string | null {
  const result = httpUrlSchema.safeParse(withScheme(input));
  if (!result.success) return null;
  // Require a dot or localhost-style host with port so half-typed words don't trigger previews.
  const { hostname } = new URL(result.data);
  return hostname.includes('.') || hostname.includes(':') || hostname === 'localhost'
    ? result.data
    : null;
}

export function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    // Stored URLs are validated; fall back to the raw string for anything unexpected.
    return url;
  }
}

/**
 * The letter that stands for a site when it has no icon: from the site's own name, not a
 * subdomain (dict.leo.org → L, de.wikipedia.org → W, bbc.co.uk → B).
 */
export function siteLetter(url: string): string {
  const parts = hostname(url).split('.');
  if (parts.length < 2 || /^[\d:]+$/.test(parts.join('')))
    return (parts[0] ?? '').charAt(0).toUpperCase() || '?';
  const tld = parts.at(-1) ?? '';
  const second = parts.at(-2) ?? '';
  // Country domains with a second level (co.uk, com.au, …).
  const name = parts.length >= 3 && tld.length === 2 && second.length <= 3 ? parts.at(-3) : second;
  return (name ?? '').charAt(0).toUpperCase() || '?';
}
