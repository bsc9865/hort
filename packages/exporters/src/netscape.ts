import type { ExportBookmark, ExportV1, HtmlExportStructure } from '@hort/shared';
import {
  bookmarksByCollection,
  collectionTree,
  tagNames,
  isWebLink,
  visibleBookmarks,
  type CollectionNode,
} from './model.js';

/** Escapes text and attribute values (also newlines in attributes, e.g. multi-line notes). */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\r\n', '&#10;')
    .replaceAll('\n', '&#10;')
    .replaceAll('\r', '&#10;');
}

const seconds = (iso: string) => String(Math.floor(Date.parse(iso) / 1000));

function bookmarkLine(bookmark: ExportBookmark, tags: Map<string, string>, indent: string): string {
  // Tags are comma-separated in this format; commas inside a tag name become spaces.
  const tagList = bookmark.tags
    .map((t) => tags.get(t.tagId)?.replaceAll(',', ' ').trim())
    .filter((name): name is string => Boolean(name));
  const attrs = [
    `HREF="${escapeHtml(bookmark.url)}"`,
    `ADD_DATE="${seconds(bookmark.createdAt)}"`,
    `LAST_MODIFIED="${seconds(bookmark.updatedAt)}"`,
    ...(tagList.length > 0 ? [`TAGS="${escapeHtml(tagList.join(','))}"`] : []),
    // Non-standard but used by Bookmark Ninja; browsers ignore unknown attributes.
    ...(bookmark.note ? [`NOTES="${escapeHtml(bookmark.note)}"`] : []),
  ];
  const lines = [
    `${indent}<DT><A ${attrs.join(' ')}>${escapeHtml(bookmark.title || bookmark.url)}</A>`,
  ];
  if (bookmark.description) lines.push(`${indent}<DD>${escapeHtml(bookmark.description)}`);
  return lines.join('\n');
}

function folder(name: string, indent: string, body: string[], addDate?: string): string[] {
  const date = addDate ? ` ADD_DATE="${seconds(addDate)}"` : '';
  return [
    `${indent}<DT><H3${date}>${escapeHtml(name)}</H3>`,
    `${indent}<DL><p>`,
    ...body,
    `${indent}</DL><p>`,
  ];
}

/**
 * Netscape bookmark file (understood by every browser and most bookmark services).
 * `collections`: folders mirror the collection tree, bookmarks in several collections appear
 * in each, bookmarks without collection sit at the top level. `cockpit`: tabs and groups
 * become folders (cockpit links only). Trashed bookmarks are left out.
 */
export function toNetscapeHtml(
  data: ExportV1,
  structure: HtmlExportStructure = 'collections',
): string {
  const tags = tagNames(data);
  // Browsers can only open web addresses: notes and uploads are left out here.
  const visible = visibleBookmarks(data).filter(isWebLink);
  const body: string[] = [];

  if (structure === 'collections') {
    const inCollection = bookmarksByCollection(visible);
    const render = (nodes: CollectionNode[], indent: string): string[] =>
      nodes.flatMap((node) =>
        folder(
          node.collection.name,
          indent,
          [
            ...render(node.children, `${indent}    `),
            ...(inCollection.get(node.collection.id) ?? []).map((b) =>
              bookmarkLine(b, tags, `${indent}    `),
            ),
          ],
          node.collection.createdAt,
        ),
      );
    body.push(...render(collectionTree(data), '    '));
    for (const bookmark of visible.filter((b) => b.collections.length === 0)) {
      body.push(bookmarkLine(bookmark, tags, '    '));
    }
  } else {
    // Mirror the visible cockpit: catalog bookmarks keep hidden placements there.
    const byId = new Map(visible.filter((b) => b.status === 'active').map((b) => [b.id, b]));
    const tabs = [...data.dashboard.tabs].sort((a, b) => a.sortOrder - b.sortOrder);
    for (const tab of tabs) {
      const groups = [...tab.groups].sort(
        (a, b) => a.column - b.column || a.sortOrder - b.sortOrder,
      );
      body.push(
        ...folder(
          tab.name,
          '    ',
          groups.flatMap((group) =>
            folder(
              group.name,
              '        ',
              [...group.items]
                .sort((a, b) => a.sortOrder - b.sortOrder)
                .map((item) => byId.get(item.bookmarkId))
                .filter((b): b is ExportBookmark => b !== undefined)
                .map((b) => bookmarkLine(b, tags, '            ')),
            ),
          ),
        ),
      );
    }
  }

  return [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<!-- This is an automatically generated file.',
    '     It will be read and overwritten.',
    '     DO NOT EDIT! -->',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
    ...body,
    '</DL><p>',
    '',
  ].join('\n');
}
