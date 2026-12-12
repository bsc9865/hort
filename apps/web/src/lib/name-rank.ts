import { hostname } from './url.js';

/**
 * Orders bookmarks found by name the way people expect when they type a few letters of it
 * (review 3, N-K12): titles that start a word with what was typed first, then titles that contain
 * it, then addresses that do, then everything else, each keeping the search's own order.
 */
export function rankByName<T extends { title: string; url: string }>(
  items: readonly T[],
  typed: string,
): T[] {
  const words = typed.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...items];
  const score = (item: T): number => {
    const title = item.title.toLocaleLowerCase();
    const titleWords = title.split(/[^\p{L}\p{N}]+/u);
    if (words.every((word) => titleWords.some((part) => part.startsWith(word)))) return 0;
    if (words.every((word) => title.includes(word))) return 1;
    const host = hostname(item.url).toLocaleLowerCase();
    if (words.every((word) => host.includes(word) || title.includes(word))) return 2;
    return 3;
  };
  return items
    .map((item, index) => ({ item, index, score: score(item) }))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map(({ item }) => item);
}
