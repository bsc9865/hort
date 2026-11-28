import type { ExportBookmark, ExportV1 } from '@hort/shared';
import { collectionPaths, isWebLink, tagNames, visibleBookmarks } from './model.js';

export interface ExportFile {
  /** Relative path inside the archive, with `/` separators. */
  path: string;
  content: string;
}

export interface ObsidianLabels {
  note: string;
  highlights: string;
}

/** Characters not allowed in file names on Windows, macOS or Linux (and Obsidian's link syntax). */
// eslint-disable-next-line no-control-regex -- control characters are exactly what must go.
const UNSAFE = /[\\/:*?"<>|#^[\]\u0000-\u001f]/g;
const NAME_MAX = 120;

/** A file or folder name: unsafe characters become spaces, no leading dots, at most 120 chars. */
export function safeFileName(value: string, fallback = 'Untitled'): string {
  const cleaned = value
    .replace(UNSAFE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '')
    .slice(0, NAME_MAX)
    .trim();
  return cleaned === '' ? fallback : cleaned;
}

/** Obsidian tags allow letters, digits, `_`, `-` and `/` (nesting), no spaces. */
export function obsidianTag(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_\-/]/gu, '');
}

/** YAML double-quoted scalar (JSON strings are valid YAML). */
const yaml = (value: string) => JSON.stringify(value);

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    // Notes and odd URLs: the URL itself is the name.
    return url;
  }
}

function noteFile(
  bookmark: ExportBookmark,
  context: {
    tags: Map<string, string>;
    paths: Map<string, string[]>;
    highlights: NonNullable<ExportV1['highlights']>;
    labels: ObsidianLabels;
  },
): string {
  const tags = bookmark.tags
    .map((link) => context.tags.get(link.tagId))
    .filter((name): name is string => Boolean(name))
    .map(obsidianTag)
    .filter((tag) => tag !== '');
  const collections = bookmark.collections
    .map((link) => context.paths.get(link.collectionId)?.join(' / '))
    .filter((path): path is string => Boolean(path));
  const title = bookmark.title || hostOf(bookmark.url);
  const front = [
    '---',
    `title: ${yaml(title)}`,
    ...(isWebLink(bookmark) ? [`url: ${yaml(bookmark.url)}`] : [`type: ${bookmark.type}`]),
    ...(tags.length > 0 ? ['tags:', ...tags.map((tag) => `  - ${yaml(tag)}`)] : []),
    ...(collections.length > 0
      ? ['collections:', ...collections.map((path) => `  - ${yaml(path)}`)]
      : []),
    `created: ${bookmark.createdAt}`,
    `status: ${bookmark.status}`,
    `read: ${bookmark.readState}`,
    ...(bookmark.pinned ? ['pinned: true'] : []),
    `hort-id: ${yaml(bookmark.id)}`,
    '---',
  ];
  const body = [`# ${title}`];
  if (isWebLink(bookmark)) body.push('', `<${bookmark.url.replaceAll('>', '%3E')}>`);
  if (bookmark.file) body.push('', `File: ${bookmark.file.name}`);
  if (bookmark.description) body.push('', bookmark.description);
  if (bookmark.note.trim()) body.push('', `## ${context.labels.note}`, '', bookmark.note.trim());
  const marks = context.highlights
    .filter((h) => h.bookmarkId === bookmark.id)
    .sort((a, b) => a.position - b.position);
  if (marks.length > 0) {
    body.push('', `## ${context.labels.highlights}`);
    for (const mark of marks) {
      body.push('', ...mark.text.split(/\r?\n/).map((line) => `> ${line}`));
      if (mark.note.trim()) body.push('', mark.note.trim());
    }
  }
  return `${[...front, ...body].join('\n')}\n`;
}

/**
 * An Obsidian vault (or any Markdown folder): one note per bookmark with YAML front matter (url,
 * tags, collections, dates), the description, the note and the highlights. Notes live in a
 * folder per collection path (the first collection of the bookmark); others at the top. Equal
 * titles get " (2)", " (3)" … Trashed bookmarks are left out.
 */
export function toObsidianFiles(
  data: ExportV1,
  labels: ObsidianLabels = { note: 'Note', highlights: 'Highlights' },
): ExportFile[] {
  const tags = tagNames(data);
  const paths = collectionPaths(data);
  const highlights = data.highlights ?? [];
  const taken = new Set<string>();
  const files: ExportFile[] = [];
  for (const bookmark of visibleBookmarks(data)) {
    const first = [...bookmark.collections].sort((a, b) => a.sortOrder - b.sortOrder)[0];
    const folder = (first ? (paths.get(first.collectionId) ?? []) : []).map((name) =>
      safeFileName(name, 'Collection'),
    );
    const base = safeFileName(bookmark.title || hostOf(bookmark.url));
    let path = [...folder, `${base}.md`].join('/');
    for (let n = 2; taken.has(path.toLowerCase()); n += 1) {
      path = [...folder, `${base} (${String(n)}).md`].join('/');
    }
    taken.add(path.toLowerCase());
    files.push({ path, content: noteFile(bookmark, { tags, paths, highlights, labels }) });
  }
  return files;
}
