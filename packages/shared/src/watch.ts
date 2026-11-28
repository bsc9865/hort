import { z } from 'zod';

/** Watched pages are fetched again this often (ADR 0055). */
export const WATCH_INTERVAL_DAYS = 7;
/** Paragraphs kept per version (enough for long articles, bounded for the database). */
export const WATCH_PARAGRAPHS_MAX = 2000;

/** Change detection state of a bookmark; null on bookmarks that are not watched. */
export const pageWatchSchema = z
  .object({
    /** Last successful fetch; null until the first check (the baseline). */
    checkedAt: z.iso.datetime().nullable(),
    /** When the text last changed; null if it never did. */
    changedAt: z.iso.datetime().nullable(),
    /** The last change was not looked at yet. */
    unseen: z.boolean(),
    /** Error of the last check, e.g. "HTTP 404"; null when it worked. */
    lastError: z.string().nullable(),
  })
  .meta({ id: 'PageWatch' });
export type PageWatch = z.infer<typeof pageWatchSchema>;

export const pageDiffPartSchema = z.object({
  kind: z.enum(['same', 'added', 'removed']),
  text: z.string(),
});
export type PageDiffPart = z.infer<typeof pageDiffPartSchema>;

export const pageChangesSchema = z
  .object({
    watch: pageWatchSchema.nullable(),
    /** Paragraph diff of the last change (unchanged runs shortened to one paragraph of context). */
    diff: z.array(pageDiffPartSchema),
  })
  .meta({ id: 'PageChanges' });
export type PageChanges = z.infer<typeof pageChangesSchema>;

/**
 * Paragraph diff (longest common subsequence). Long unchanged runs keep only one paragraph of
 * context on each side, joined by an empty "same" part ("…").
 */
export function diffParagraphs(before: string[], after: string[], context = 1): PageDiffPart[] {
  const a = before.slice(0, WATCH_PARAGRAPHS_MAX);
  const b = after.slice(0, WATCH_PARAGRAPHS_MAX);
  // Trim the common start and end first: most changes are small.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const rows = midA.length + 1;
  const cols = midB.length + 1;
  const table = new Uint32Array(rows * cols);
  for (let i = midA.length - 1; i >= 0; i -= 1) {
    for (let j = midB.length - 1; j >= 0; j -= 1) {
      table[i * cols + j] =
        midA[i] === midB[j]
          ? (table[(i + 1) * cols + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * cols + j] ?? 0, table[i * cols + j + 1] ?? 0);
    }
  }
  const parts: PageDiffPart[] = a.slice(0, start).map((text) => ({ kind: 'same', text }));
  let i = 0;
  let j = 0;
  while (i < midA.length || j < midB.length) {
    if (i < midA.length && j < midB.length && midA[i] === midB[j]) {
      parts.push({ kind: 'same', text: midA[i] ?? '' });
      i += 1;
      j += 1;
    } else if (
      j < midB.length &&
      (i >= midA.length || (table[i * cols + j + 1] ?? 0) >= (table[(i + 1) * cols + j] ?? 0))
    ) {
      parts.push({ kind: 'added', text: midB[j] ?? '' });
      j += 1;
    } else {
      parts.push({ kind: 'removed', text: midA[i] ?? '' });
      i += 1;
    }
  }
  parts.push(...a.slice(endA).map((text) => ({ kind: 'same' as const, text })));

  // Shorten unchanged runs to `context` paragraphs around changes.
  const changed = parts.map((part) => part.kind !== 'same');
  const near = (index: number) => {
    for (
      let k = Math.max(0, index - context);
      k <= Math.min(parts.length - 1, index + context);
      k += 1
    ) {
      if (changed[k]) return true;
    }
    return false;
  };
  const result: PageDiffPart[] = [];
  parts.forEach((part, index) => {
    if (part.kind !== 'same' || near(index)) result.push(part);
    else if (result.at(-1)?.text !== '' || result.at(-1)?.kind !== 'same') {
      result.push({ kind: 'same', text: '' });
    }
  });
  return result;
}
