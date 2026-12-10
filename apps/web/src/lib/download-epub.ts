/** What came of downloading a collection as an e-book (ADR 0096). */
export type EpubDownload =
  { ok: true; articles: number; bookmarks: number } | { ok: false; reason: 'none' | 'failed' };

/**
 * Loads the collection's e-book and hands it to the browser as a file. Fetched rather than a
 * plain download link, so a collection without reader views gets a message instead of a
 * mysterious error file, and the person learns how many articles made it in.
 */
export async function downloadCollectionEpub(collectionId: string): Promise<EpubDownload> {
  let response: Response;
  try {
    response = await fetch(`/api/collections/${encodeURIComponent(collectionId)}/epub`, {
      credentials: 'same-origin',
    });
  } catch {
    return { ok: false, reason: 'failed' };
  }
  if (response.status === 404) return { ok: false, reason: 'none' };
  if (!response.ok) return { ok: false, reason: 'failed' };
  const name =
    /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ??
    'hort.epub';
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
  const articles = Number(response.headers.get('x-hort-epub-articles') ?? 0);
  const bookmarks = Number(response.headers.get('x-hort-epub-bookmarks') ?? articles);
  return { ok: true, articles, bookmarks };
}
