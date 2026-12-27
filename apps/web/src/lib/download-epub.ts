import { desktop, isDesktop, type SavedDownload } from './desktop.js';

/** What came of downloading a collection as an e-book (ADR 0096). */
export type EpubDownload =
  | {
      ok: true;
      articles: number;
      bookmarks: number;
      /** Where the desktop app saved it; a browser keeps it to itself. */
      saved: SavedDownload | null;
    }
  | { ok: false; reason: 'none' | 'failed' };

function counts(headers: (name: string) => string | null | undefined) {
  const articles = Number(headers('x-hort-epub-articles') ?? 0);
  const bookmarks = Number(headers('x-hort-epub-bookmarks') ?? articles);
  return { articles, bookmarks };
}

/** The app saves the file itself: its web view cannot download from `hort://`. */
async function saveInApp(path: string): Promise<EpubDownload> {
  let saved: SavedDownload;
  try {
    saved = await desktop.downloadApi(path);
  } catch {
    return { ok: false, reason: 'failed' };
  }
  if (saved.status === 404) return { ok: false, reason: 'none' };
  if (saved.path === null) return { ok: false, reason: 'failed' };
  return { ok: true, ...counts((name) => saved.headers[name]), saved };
}

/**
 * Loads the collection's e-book and hands it to the browser as a file. Fetched rather than a
 * plain download link, so a collection without reader views gets a message instead of a
 * mysterious error file, and the person learns how many articles made it in.
 */
export async function downloadCollectionEpub(collectionId: string): Promise<EpubDownload> {
  const path = `/api/collections/${encodeURIComponent(collectionId)}/epub`;
  if (isDesktop) return saveInApp(path);
  let response: Response;
  try {
    response = await fetch(path, { credentials: 'same-origin' });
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
  return { ok: true, ...counts((name) => response.headers.get(name)), saved: null };
}
