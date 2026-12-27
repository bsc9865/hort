import { csvRecords } from '../csv.js';
import { ImportBuilder, noteWithHighlights, parseDate } from './common.js';

const has = (header: string[], ...names: string[]) => names.every((name) => header.includes(name));

/** Raindrop.io "Export → CSV": id,title,note,excerpt,url,folder,tags,created,cover,highlights,favorite. */
export function parseRaindropCsv(text: string) {
  const { records } = csvRecords(text);
  const builder = new ImportBuilder();
  for (const r of records) {
    // "Unsorted" is Raindrop's inbox, not a collection; nested collections are "Parent/Child".
    const folder = (r.folder ?? '').trim();
    builder.add({
      url: r.url,
      title: r.title,
      description: r.excerpt,
      note: noteWithHighlights(r.note ?? '', [r.highlights ?? ''], 'Highlights'),
      tags: (r.tags ?? '').split(','),
      addedAt: parseDate(r.created),
      folderPath: folder === '' || folder === 'Unsorted' ? [] : folder.split('/'),
      pinned: (r.favorite ?? '').trim().toLowerCase() === 'true',
    });
  }
  return builder.result();
}

/** Instapaper "Export CSV": URL,Title,Selection,Folder,Timestamp[,Tags]. */
export function parseInstapaperCsv(text: string) {
  const { records } = csvRecords(text);
  const builder = new ImportBuilder();
  for (const r of records) {
    const folder = (r.folder ?? '').trim();
    builder.add({
      url: r.url,
      title: r.title,
      description: r.selection,
      tags: instapaperTags(r.tags ?? ''),
      addedAt: parseDate(r.timestamp),
      // Unread, Archive and Starred are states, every other folder is a real folder.
      folderPath: ['', 'Unread', 'Archive', 'Starred'].includes(folder) ? [] : [folder],
      readState: folder === 'Archive' ? 'read' : null,
      pinned: folder === 'Starred',
    });
  }
  return builder.result();
}

/** Tags are a JSON array in newer exports, comma-separated in others. */
function instapaperTags(value: string): string[] {
  const text = value.trim();
  if (text.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed)) {
        return parsed.flatMap((tag: unknown) =>
          typeof tag === 'string'
            ? [tag]
            : tag && typeof tag === 'object' && 'name' in tag && typeof tag.name === 'string'
              ? [tag.name]
              : [],
        );
      }
    } catch {
      // Not JSON after all: fall back to the comma-separated form below.
    }
  }
  return text.split(',');
}

/** Pocket export (2024+, CSV in a ZIP): title,url,time_added,tags,status. */
export function parsePocketCsv(text: string) {
  const { records } = csvRecords(text);
  const builder = new ImportBuilder();
  for (const r of records) {
    builder.add({
      url: r.url,
      title: r.title,
      tags: (r.tags ?? '').split('|'),
      addedAt: parseDate(r.time_added),
      readState: (r.status ?? '').trim() === 'archive' ? 'read' : null,
    });
  }
  return builder.result();
}

/**
 * Any CSV with a "url" column – Hort's own CSV export first of all (url, title, description,
 * note, tags, collections, read_state, pinned, created_at), but also a plain url,title table.
 */
export function parseGenericCsv(text: string) {
  const { records } = csvRecords(text);
  const builder = new ImportBuilder();
  // Hort's export guards cells against spreadsheet formulas with a leading apostrophe.
  const cell = (value: string | undefined) => {
    const text = value ?? '';
    return /^'[=+\-@\t\r]/.test(text) ? text.slice(1) : text;
  };
  for (const r of records) {
    const readState = cell(r.read_state).trim().toLowerCase();
    const entry = {
      url: cell(r.url),
      title: cell(r.title ?? r.name),
      description: cell(r.description ?? r.excerpt),
      note: cell(r.note ?? r.notes),
      tags: cell(r.tags).split(','),
      addedAt: parseDate(cell(r.created_at ?? r.created ?? r.date)),
      readState:
        readState === 'unread' || readState === 'reading' || readState === 'read'
          ? readState
          : null,
      pinned: ['true', '1', 'yes'].includes(cell(r.pinned).trim().toLowerCase()),
    } as const;
    // "A / B; C" – one entry per collection, which the import merges into one bookmark.
    const paths = cell(r.collections ?? r.folder)
      .split(';')
      .map((path) =>
        path
          .split(' / ')
          .map((name) => name.trim())
          .filter(Boolean),
      )
      .filter((path) => path.length > 0);
    if (paths.length === 0) builder.add(entry);
    for (const folderPath of paths) builder.add({ ...entry, folderPath });
  }
  return builder.result();
}

export type CsvFormat = 'raindrop' | 'instapaper' | 'pocket' | 'csv';

/** Which service wrote this CSV, by its header line. */
export function detectCsv(text: string): CsvFormat | null {
  const firstLine = (text.startsWith('﻿') ? text.slice(1) : text).split(/\r?\n/, 1)[0] ?? '';
  if (!firstLine.includes(',')) return null;
  const header = firstLine
    .split(',')
    .map((name) => name.trim().replace(/^"|"$/g, '').toLowerCase());
  if (has(header, 'url', 'folder', 'tags', 'created') && has(header, 'excerpt')) return 'raindrop';
  if (has(header, 'url', 'title', 'selection', 'folder')) return 'instapaper';
  if (has(header, 'url', 'title', 'time_added')) return 'pocket';
  if (has(header, 'url')) return 'csv';
  return null;
}
