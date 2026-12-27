import { z } from 'zod';
import { InvalidImportFileError } from '../netscape.js';
import { ImportBuilder, noteWithHighlights, parseDate } from './common.js';

// The schemas are lenient on purpose: unknown fields are ignored, missing ones are optional.
const text = z.string().nullish();
const flag = z.union([z.boolean(), z.string(), z.number()]).nullish();

const pinboardSchema = z.array(
  z.looseObject({
    href: text,
    description: text,
    extended: text,
    tags: text,
    time: text,
    toread: text,
  }),
);

/** Pinboard JSON export: [{href, description (title), extended, tags (space-separated), time, toread}]. */
export function parsePinboardJson(data: unknown) {
  const items = pinboardSchema.parse(data);
  const builder = new ImportBuilder();
  for (const item of items) {
    builder.add({
      url: item.href,
      title: item.description,
      description: item.extended,
      tags: (item.tags ?? '').split(/\s+/),
      addedAt: parseDate(item.time),
    });
  }
  return builder.result();
}

const karakeepSchema = z.looseObject({
  bookmarks: z.array(
    z.looseObject({
      createdAt: z.union([z.number(), z.string()]).nullish(),
      title: text,
      tags: z.array(z.string()).nullish(),
      content: z
        .looseObject({ type: z.string(), url: text, text: text, sourceUrl: text })
        .nullish(),
      note: text,
      archived: flag,
      favourited: flag,
    }),
  ),
});

/** Karakeep (formerly Hoarder) JSON export: {bookmarks: [{createdAt, title, tags, content, note}]}. */
export function parseKarakeepJson(data: unknown) {
  const { bookmarks } = karakeepSchema.parse(data);
  const builder = new ImportBuilder();
  for (const item of bookmarks) {
    // Text notes and uploaded files have no address; they are counted as skipped.
    const url = item.content?.type === 'link' ? item.content.url : item.content?.sourceUrl;
    builder.add({
      url,
      title: item.title ?? (item.content?.type === 'text' ? item.content.text?.slice(0, 80) : ''),
      note: item.note,
      tags: item.tags ?? [],
      addedAt: parseDate(item.createdAt),
      readState: item.archived === true ? 'read' : null,
      pinned: item.favourited === true,
    });
  }
  return builder.result();
}

const linkwardenSchema = z.looseObject({
  collections: z.array(
    z.looseObject({
      id: z.union([z.number(), z.string()]),
      name: z.string(),
      parentId: z.union([z.number(), z.string()]).nullish(),
      links: z
        .array(
          z.looseObject({
            name: text,
            url: text,
            description: text,
            tags: z.array(z.looseObject({ name: z.string() })).nullish(),
            createdAt: text,
            importDate: text,
            pinnedBy: z.array(z.unknown()).nullish(),
          }),
        )
        .nullish(),
    }),
  ),
});

/** Linkwarden JSON backup (Settings → Migrate data): collections with parentId and links. */
export function parseLinkwardenJson(data: unknown) {
  const { collections } = linkwardenSchema.parse(data);
  const byId = new Map(collections.map((c) => [String(c.id), c]));
  const pathOf = (id: string): string[] => {
    const path: string[] = [];
    let current = byId.get(id);
    while (current && path.length < 20) {
      path.unshift(current.name);
      current = current.parentId == null ? undefined : byId.get(String(current.parentId));
    }
    return path;
  };
  const builder = new ImportBuilder();
  for (const collection of collections) {
    const folderPath = pathOf(String(collection.id));
    builder.folder(folderPath);
    for (const link of collection.links ?? []) {
      builder.add({
        url: link.url,
        title: link.name,
        description: link.description,
        tags: (link.tags ?? []).map((tag) => tag.name),
        addedAt: parseDate(link.importDate) ?? parseDate(link.createdAt),
        folderPath,
        pinned: (link.pinnedBy ?? []).length > 0,
      });
    }
  }
  return builder.result();
}

const omnivoreSchema = z.array(
  z.looseObject({
    slug: text,
    title: text,
    description: text,
    url: text,
    state: text,
    readingProgress: z.number().nullish(),
    labels: z.array(z.union([z.string(), z.looseObject({ name: z.string() })])).nullish(),
    savedAt: text,
  }),
);

/**
 * Omnivore export: metadata_*.json arrays; highlights come as Markdown files per slug
 * (`highlights/{slug}.md`) and are added to the note.
 */
export function parseOmnivoreJson(files: unknown[], highlights = new Map<string, string>()) {
  const builder = new ImportBuilder();
  for (const data of files) {
    for (const item of omnivoreSchema.parse(data)) {
      const progress = item.readingProgress ?? 0;
      builder.add({
        url: item.url,
        title: item.title,
        description: item.description,
        note: noteWithHighlights('', [highlights.get(item.slug ?? '') ?? ''], 'Highlights'),
        tags: (item.labels ?? []).map((label) => (typeof label === 'string' ? label : label.name)),
        addedAt: parseDate(item.savedAt),
        readState:
          item.state === 'Archived' || progress >= 98 ? 'read' : progress > 0 ? 'reading' : null,
      });
    }
  }
  return builder.result();
}

export type JsonFormat = 'pinboard' | 'karakeep' | 'linkwarden' | 'omnivore';

/** Which service wrote this JSON, by its shape. */
export function detectJson(data: unknown): JsonFormat | null {
  if (Array.isArray(data)) {
    const first: unknown = data[0];
    if (!first || typeof first !== 'object') return null;
    if ('href' in first && ('description' in first || 'hash' in first)) return 'pinboard';
    if ('url' in first && ('savedAt' in first || 'slug' in first)) return 'omnivore';
    return null;
  }
  if (data && typeof data === 'object') {
    if ('bookmarks' in data && Array.isArray(data.bookmarks)) return 'karakeep';
    if ('collections' in data && Array.isArray(data.collections)) return 'linkwarden';
  }
  return null;
}

/** Zod errors of a detected format become a typed import error. */
export function asImportError(error: unknown): never {
  if (error instanceof z.ZodError) {
    throw new InvalidImportFileError(
      'The file does not have the expected structure',
      'invalid_structure',
    );
  }
  throw error;
}
