import { z } from 'zod';

export const URL_MAX_LENGTH = 2048;

/** An absolute http(s) URL as entered by a user or client. */
export const httpUrlSchema = z
  .string()
  .trim()
  .max(URL_MAX_LENGTH)
  .pipe(z.url({ protocol: /^https?$/ }));

/** Query parameters that only track the visitor and never change the page content. */
const TRACKING_PARAM =
  /^(utm_[a-z0-9_]+|fbclid|gclid|dclid|gbraid|wbraid|msclkid|yclid|twclid|igshid|mc_cid|mc_eid|_hsenc|_hsmi|mkt_tok|ref_src|s_cid|spm)$/i;

/**
 * Canonical form of a URL used to detect duplicates – never shown or opened.
 * Treats http/https, `www.`, default ports, fragments, credentials, trailing slashes,
 * tracking parameters and parameter order as irrelevant.
 */
export function normalizeUrl(input: string): string {
  const url = new URL(input.trim());
  if (url.protocol === 'http:') url.protocol = 'https:';
  url.username = '';
  url.password = '';
  url.hash = '';
  if (url.hostname.startsWith('www.')) url.hostname = url.hostname.slice(4);
  if (url.hostname.endsWith('.')) url.hostname = url.hostname.slice(0, -1);
  if (url.port === '80' || url.port === '443') url.port = '';

  const params = [...url.searchParams].filter(([key]) => !TRACKING_PARAM.test(key));
  params.sort(([a, av], [b, bv]) => (a === b ? av.localeCompare(bv) : a.localeCompare(b)));
  url.search = new URLSearchParams(params).toString();

  if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
    url.pathname = url.pathname.replace(/\/+$/, '');
  }
  return url.toString();
}
