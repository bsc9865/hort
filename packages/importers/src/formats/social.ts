import { parseCsv } from '../csv.js';
import { InvalidImportFileError, type ParsedImport } from '../netscape.js';
import type { ZipEntry } from '../zip.js';
import { ImportBuilder, parseDate } from './common.js';

const utf8 = (data: Buffer) => data.toString('utf8').replace(/^\uFEFF/, '');

/** `window.YTD.bookmark.part0 = [...]` → the array (X/Twitter archive files). */
function ytdArray(text: string): unknown[] {
  const start = text.indexOf('[');
  if (start === -1) return [];
  try {
    const value: unknown = JSON.parse(text.slice(start));
    return Array.isArray(value) ? value : [];
  } catch {
    // A damaged file: nothing usable in it.
    return [];
  }
}

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
const text = (value: unknown) => (typeof value === 'string' ? value : '');

export const isTwitterArchive = (entries: ZipEntry[]) =>
  entries.some((e) => /(^|\/)data\/(bookmarks?|like)\.js$/i.test(e.name));

/**
 * X (Twitter) archive (ADR 0068): bookmarks (`data/bookmarks.js`) and likes (`data/like.js`) as
 * links to the posts, in the collections "X / Bookmarks" and "X / Likes".
 */
export function parseTwitterArchive(entries: ZipEntry[]): ParsedImport {
  const builder = new ImportBuilder();
  for (const entry of entries) {
    const bookmarks = /(^|\/)data\/bookmarks?\.js$/i.test(entry.name);
    const likes = /(^|\/)data\/like\.js$/i.test(entry.name);
    if (!bookmarks && !likes) continue;
    for (const item of ytdArray(utf8(entry.data))) {
      const inner = field(item, bookmarks ? 'bookmark' : 'like');
      const id = text(field(inner, 'tweetId'));
      if (!/^\d+$/.test(id)) continue;
      const full = text(field(inner, 'fullText')).replace(/\s+/g, ' ').trim();
      builder.add({
        url: `https://x.com/i/web/status/${id}`,
        title: full !== '' ? full : `X post ${id}`,
        folderPath: ['X', bookmarks ? 'Bookmarks' : 'Likes'],
      });
    }
  }
  return builder.result();
}

export const isRedditExport = (entries: ZipEntry[]) =>
  entries.some((e) => /(^|\/)saved_(posts|comments)\.csv$/i.test(e.name));

/** Reddit data export (ADR 0068): saved posts and comments by their permalinks. */
export function parseRedditExport(entries: ZipEntry[]): ParsedImport {
  const builder = new ImportBuilder();
  for (const entry of entries) {
    const kind = /(^|\/)saved_(posts|comments)\.csv$/i.exec(entry.name)?.[2]?.toLowerCase();
    if (!kind) continue;
    const [header, ...rows] = parseCsv(utf8(entry.data));
    const link = header?.findIndex((h) => h.trim().toLowerCase() === 'permalink') ?? -1;
    if (link === -1) continue;
    for (const row of rows) {
      const permalink = (row[link] ?? '').trim();
      if (permalink === '') continue;
      const url = permalink.startsWith('/') ? `https://www.reddit.com${permalink}` : permalink;
      // Titles are not part of the export: the readable part of the permalink stands in.
      const slug = /\/comments\/\w+\/([^/]+)/.exec(url)?.[1]?.replace(/_/g, ' ') ?? '';
      builder.add({
        url,
        title: slug,
        folderPath: ['Reddit', kind === 'posts' ? 'Saved posts' : 'Saved comments'],
      });
    }
  }
  return builder.result();
}

const PLAYLIST = /(^|\/)playlists\/([^/]+?)(?:-videos)?\.csv$/i;

export const isYoutubeTakeout = (entries: ZipEntry[]) =>
  entries.some((e) => PLAYLIST.test(e.name) && /youtube/i.test(e.name));

/**
 * YouTube playlists from Google Takeout (ADR 0068), "Watch later" included: one collection
 * "YouTube / <playlist>" each; videos with the date they were added.
 */
export function parseYoutubeTakeout(entries: ZipEntry[]): ParsedImport {
  const builder = new ImportBuilder();
  for (const entry of entries) {
    const name = PLAYLIST.exec(entry.name)?.[2];
    if (!name || !/youtube/i.test(entry.name)) continue;
    const rows = parseCsv(utf8(entry.data));
    // Older exports put playlist details above the video table.
    const headerIndex = rows.findIndex((row) => /^video id$/i.test((row[0] ?? '').trim()));
    if (headerIndex === -1) continue;
    for (const row of rows.slice(headerIndex + 1)) {
      const id = (row[0] ?? '').trim();
      if (!/^[\w-]{6,20}$/.test(id)) continue;
      builder.add({
        url: `https://www.youtube.com/watch?v=${id}`,
        addedAt: parseDate(row[1]),
        folderPath: ['YouTube', name],
      });
    }
  }
  return builder.result();
}

/** One page of Hacker News favorites (news.ycombinator.com/favorites?id=…). */
export function parseHackerNewsFavorites(html: string): {
  items: { url: string; title: string }[];
  hasMore: boolean;
} {
  const items: { url: string; title: string }[] = [];
  const pattern =
    /<tr class=['"]athing[^'"]*['"] id=['"](\d+)['"][\s\S]*?<span class=['"]titleline['"]>\s*<a href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/g;
  for (const match of html.matchAll(pattern)) {
    const [, id = '', href = '', rawTitle = ''] = match;
    const decoded = (value: string) =>
      value
        .replace(/<[^>]+>/g, '')
        .replace(/&#x27;|&#39;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .trim();
    const url = decoded(href);
    items.push({
      // "Ask HN" and other text posts link to their discussion.
      url: /^https?:\/\//i.test(url) ? url : `https://news.ycombinator.com/item?id=${id}`,
      title: decoded(rawTitle),
    });
  }
  return { items, hasMore: /class=['"]morelink['"]/.test(html) };
}

/** Turns collected Hacker News favorites into an import (collection "Hacker News"). */
export function hackerNewsImport(items: { url: string; title: string }[]): ParsedImport {
  if (items.length === 0)
    throw new InvalidImportFileError('No favorites found for this user', 'no_favorites');
  const builder = new ImportBuilder();
  for (const item of items) {
    builder.add({ url: item.url, title: item.title, folderPath: ['Hacker News'] });
  }
  return builder.result();
}
