import { z } from 'zod';

export const TAG_NAME_MAX = 100;
export const TAGS_PER_BOOKMARK_MAX = 100;

/** A tag name: trimmed, inner whitespace collapsed, 1–100 characters. */
export const tagNameSchema = z
  .string()
  .transform((value) => value.trim().replace(/\s+/g, ' '))
  .pipe(z.string().min(1).max(TAG_NAME_MAX));

/** Tag names for a bookmark; duplicates (case-insensitive) are dropped, first spelling wins. */
export const tagListSchema = z
  .array(tagNameSchema)
  .max(TAGS_PER_BOOKMARK_MAX)
  .transform((names) => {
    const seen = new Set<string>();
    return names.filter((name) => {
      const key = tagKey(name);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  });

/** Case-insensitive identity of a tag name (Unicode-aware, unlike SQLite's lower()). */
export function tagKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export const tagSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    /** Bookmarks with this tag, trash excluded. */
    count: z.number().int().nonnegative(),
  })
  .meta({ id: 'Tag' });
export type Tag = z.infer<typeof tagSchema>;

export const tagListQuerySchema = z.object({
  /** Prefix or word-start match on the name, case-insensitive; empty lists the most used tags. */
  q: z.string().max(TAG_NAME_MAX).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(20),
});

export const tagListResponseSchema = z
  .object({ items: z.array(tagSchema) })
  .meta({ id: 'TagList' });
export type TagListResponse = z.infer<typeof tagListResponseSchema>;
