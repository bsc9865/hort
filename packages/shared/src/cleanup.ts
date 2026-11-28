import { z } from 'zod';
import { collectionSummarySchema } from './collection.js';
import { tagSchema } from './tag.js';

/**
 * Key under which tags count as "the same" for the cleanup assistant (ADR 0056): case, accents,
 * spaces, dashes, dots and underscores do not matter, nor a plural "s" ("Web-Dev", "webdev",
 * "web devs" → "webdev").
 */
export function tagSimilarityKey(name: string): string {
  const folded = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[\s\-_./]+/g, '');
  return folded.length > 3 && folded.endsWith('s') && !folded.endsWith('ss')
    ? folded.slice(0, -1)
    : folded;
}

export interface SimilarTag {
  id: string;
  name: string;
  parentId: string | null;
  count: number;
}

/**
 * Groups of tags with the same similarity key under the same parent; the most used one (then
 * the shortest name) is the proposed target.
 */
export function similarTagGroups<T extends SimilarTag>(tags: T[]): { target: T; sources: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const tag of tags) {
    const key = `${tag.parentId ?? ''}\0${tagSimilarityKey(tag.name)}`;
    groups.set(key, [...(groups.get(key) ?? []), tag]);
  }
  return [...groups.values()]
    .flatMap((group) => {
      const [target, ...sources] = [...group].sort(
        (a, b) =>
          b.count - a.count || a.name.length - b.name.length || a.name.localeCompare(b.name),
      );
      return target && sources.length > 0 ? [{ target, sources }] : [];
    })
    .sort((a, b) => a.target.name.localeCompare(b.target.name));
}

export const cleanupSuggestionsSchema = z
  .object({
    /** Tags that look like the same tag: merge `sources` into `target`. */
    tagGroups: z.array(z.object({ target: tagSchema, sources: z.array(tagSchema) })),
    /** Tags on no bookmark at all (also not in the trash) and without child tags. */
    unusedTags: z.array(tagSchema),
    /** Collections without bookmarks and sub-collections, not shared, no smart lists. */
    emptyCollections: z.array(collectionSummarySchema),
    /** Groups of bookmarks with the same address (see GET /bookmarks/duplicates). */
    duplicateGroups: z.number().int().nonnegative(),
  })
  .meta({ id: 'CleanupSuggestions' });
export type CleanupSuggestions = z.infer<typeof cleanupSuggestionsSchema>;
