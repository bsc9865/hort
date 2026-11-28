import type { ExportBookmark, ExportV1 } from '@hort/shared';
import {
  bookmarksByCollection,
  collectionTree,
  tagNames,
  isWebLink,
  visibleBookmarks,
  type CollectionNode,
} from './model.js';

/** Escapes characters with meaning in Markdown inline text. */
export function escapeMarkdown(value: string): string {
  return value.replace(/[\\`*_{}[\]()<>#+!|~]/g, '\\$&');
}

export interface MarkdownLabels {
  title: string;
  withoutCollection: string;
  tags: string;
}

function bookmarkItem(
  bookmark: ExportBookmark,
  tags: Map<string, string>,
  labels: MarkdownLabels,
): string {
  // Angle brackets keep URLs with spaces or parentheses intact.
  const url = bookmark.url.replaceAll('>', '%3E');
  const label = escapeMarkdown(bookmark.title || bookmark.url);
  const lines = [
    `- ${isWebLink(bookmark) ? `[${label}](<${url}>)` : `**${label}**`}${
      bookmark.description ? ` – ${escapeMarkdown(bookmark.description)}` : ''
    }`,
  ];
  const names = bookmark.tags.map((t) => tags.get(t.tagId)).filter((n): n is string => Boolean(n));
  if (names.length > 0) lines.push(`  - ${labels.tags}: ${names.map(escapeMarkdown).join(', ')}`);
  if (bookmark.note) {
    lines.push(...bookmark.note.split(/\r?\n/).map((line) => (line ? `  > ${line}` : '  >')));
  }
  return lines.join('\n');
}

/**
 * Readable Markdown: one section per collection (path as heading), bookmarks as links with
 * description, tags and the note (Markdown kept as is, quoted). Trashed bookmarks are left out.
 */
export function toMarkdown(
  data: ExportV1,
  labels: MarkdownLabels = {
    title: 'Hort export',
    withoutCollection: 'Without collection',
    tags: 'Tags',
  },
): string {
  const tags = tagNames(data);
  const visible = visibleBookmarks(data);
  const inCollection = bookmarksByCollection(visible);
  const sections: string[] = [`# ${escapeMarkdown(labels.title)}`, ''];

  const walk = (nodes: CollectionNode[]) => {
    for (const node of nodes) {
      const bookmarks = inCollection.get(node.collection.id) ?? [];
      if (bookmarks.length > 0) {
        sections.push(`## ${node.path.map(escapeMarkdown).join(' / ')}`, '');
        sections.push(...bookmarks.map((b) => bookmarkItem(b, tags, labels)), '');
      }
      walk(node.children);
    }
  };
  walk(collectionTree(data));

  const loose = visible.filter((b) => b.collections.length === 0);
  if (loose.length > 0) {
    sections.push(`## ${escapeMarkdown(labels.withoutCollection)}`, '');
    sections.push(...loose.map((b) => bookmarkItem(b, tags, labels)), '');
  }
  return `${sections.join('\n').trimEnd()}\n`;
}
