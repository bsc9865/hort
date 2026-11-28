/** Pure helpers for the address-bar keyword and the quick-find window (ADR 0046). */

export interface FoundBookmark {
  id: string;
  url: string;
  title: string;
}

/** Hotkey command that opens the quick-find window (see wxt.config.ts). */
export const QUICK_FIND_COMMAND = 'quick-find';

/** Most suggestions the address bar shows (Chrome shows at most about six). */
export const OMNIBOX_SUGGESTIONS = 6;

/** Chrome parses suggestion descriptions as XML; Firefox shows them as text. */
export function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/** One line per bookmark: title and address (Chrome: address dimmed and styled as URL). */
export function toSuggestions(
  hits: FoundBookmark[],
  markup: boolean,
): { content: string; description: string }[] {
  const seen = new Set<string>();
  return hits.flatMap((hit) => {
    // The address bar refuses two suggestions with the same content.
    if (seen.has(hit.url)) return [];
    seen.add(hit.url);
    const title = hit.title.trim() || hit.url;
    const description = markup
      ? `${escapeXml(title)} <dim>–</dim> <url>${escapeXml(hit.url)}</url>`
      : `${title} – ${hit.url}`;
    return [{ content: hit.url, description }];
  });
}

/** The library search on the server for a query. */
export function searchUrl(serverUrl: string, query: string): string {
  return `${serverUrl}/library?q=${encodeURIComponent(query.trim())}`;
}

/**
 * Where Enter in the address bar leads: a chosen suggestion is an http(s) address and opens
 * directly; anything else is a search in the library.
 */
export function enteredTarget(text: string, serverUrl: string): string {
  const trimmed = text.trim();
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    try {
      return new URL(trimmed).href;
    } catch {
      // Not a valid address after all: search for it.
    }
  }
  return trimmed === '' ? `${serverUrl}/library` : searchUrl(serverUrl, trimmed);
}
