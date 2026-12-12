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

/** The letter for a site without an icon; shared with the extension's new-tab page. */
export { siteLetter } from '@hort/shared';
