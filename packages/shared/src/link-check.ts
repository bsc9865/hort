import { z } from 'zod';

/**
 * Result of the dead link checker (ADR 0029):
 * - `ok`: the page answers (also 401/403: it exists, but needs a login),
 * - `redirect`: it answers at a different address (`finalUrl`),
 * - `broken`: gone (404/410, unknown host) or failing twice in a row,
 * - `failing`: failed once (timeout, server error); checked again soon before it counts as broken,
 * - `blocked`: not checkable from this server (private address, SSRF protection).
 */
export const LINK_CHECK_STATES = ['ok', 'redirect', 'broken', 'failing', 'blocked'] as const;
export const linkCheckStateSchema = z.enum(LINK_CHECK_STATES);
export type LinkCheckState = z.infer<typeof linkCheckStateSchema>;

export const linkCheckSchema = z
  .object({
    state: linkCheckStateSchema,
    /** Last HTTP status, null for network errors. */
    httpStatus: z.number().int().nullable(),
    /** Address after redirects, when it differs from the bookmark's. */
    finalUrl: z.string().nullable(),
    checkedAt: z.iso.datetime(),
    /** Copy at the Wayback Machine for a broken link (opt-in lookup, ADR 0061). */
    waybackUrl: z.string().nullable().default(null),
  })
  .meta({ id: 'LinkCheck' });
export type LinkCheck = z.infer<typeof linkCheckSchema>;

export const linkCheckSummarySchema = z
  .object({
    /** False when the administrator disabled link checks (`LINK_CHECK=false`). */
    available: z.boolean(),
    /** The user's setting. */
    enabled: z.boolean(),
    counts: z.object({
      ok: z.number().int().min(0),
      redirect: z.number().int().min(0),
      broken: z.number().int().min(0),
      failing: z.number().int().min(0),
      blocked: z.number().int().min(0),
      /** Bookmarks not checked yet. */
      unchecked: z.number().int().min(0),
    }),
    lastCheckedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'LinkCheckSummary' });
export type LinkCheckSummary = z.infer<typeof linkCheckSummarySchema>;

export const runLinkChecksResponseSchema = z
  .object({
    /** Bookmarks scheduled for an immediate check. */
    scheduled: z.number().int().min(0),
  })
  .meta({ id: 'RunLinkChecksResponse' });

const siteHost = (url: URL) => url.hostname.toLowerCase().replace(/^www\./, '');

/**
 * A redirect not worth reporting: a site's entry page (`/`) that moves somewhere on the same
 * site – a language or home path such as deepl.com → deepl.com/en. A deep link that lands
 * elsewhere (often a dead page sent to the home page) is still reported.
 */
export function isEntryPageRedirect(from: string, to: string): boolean {
  try {
    const before = new URL(from);
    const after = new URL(to);
    return (
      siteHost(before) === siteHost(after) &&
      (before.pathname === '/' || before.pathname === '') &&
      before.search === ''
    );
  } catch {
    // Not a parsable address: report it as before.
    return false;
  }
}
