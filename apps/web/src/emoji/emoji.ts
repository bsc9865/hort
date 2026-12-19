import { useQuery } from '@tanstack/react-query';

/** The emoji groups of Unicode, in their order. */
export const EMOJI_GROUPS = [
  'smileys',
  'people',
  'nature',
  'food',
  'travel',
  'activities',
  'objects',
  'symbols',
  'flags',
] as const;
export type EmojiGroup = (typeof EMOJI_GROUPS)[number];

/** One emoji with its English and German name and keywords ("name|keyword|…"). */
export interface Emoji {
  emoji: string;
  en: string[];
  de: string[];
  group: EmojiGroup;
}

interface EmojiData {
  groups: Record<EmojiGroup, [string, string, string][]>;
}

/** All emoji, loaded when a symbol picker first opens (about 70 KB, ADR 0105). */
export async function loadEmoji(): Promise<Emoji[]> {
  const { default: raw } = await import('./emoji-data.json?raw');
  const data = JSON.parse(raw) as EmojiData;
  return EMOJI_GROUPS.flatMap((group) =>
    data.groups[group].map(([emoji, en, de]) => ({
      emoji,
      en: en.split('|'),
      de: de.split('|'),
      group,
    })),
  );
}

export function useEmoji() {
  return useQuery({
    queryKey: ['emoji'],
    queryFn: loadEmoji,
    staleTime: Infinity,
    gcTime: Infinity,
  });
}

const fold = (text: string) =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ß/g, 'ss');

/** The name in the interface's language (German for "de…", English otherwise). */
export const emojiName = (emoji: Emoji, language: string | undefined) =>
  (language?.toLowerCase().startsWith('de') ? emoji.de[0] : emoji.en[0]) ?? '';

/**
 * Emoji whose German or English name or keywords match every word of the query, best first:
 * a name starting with the query, then a keyword equal to it, then words starting with it,
 * then anything containing it. "hund" finds 🐕 🐶 🦮 🐩, "dog" the same.
 */
export function searchEmoji(all: Emoji[], query: string, limit = 120): Emoji[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const scored: { emoji: Emoji; score: number; index: number }[] = [];
  all.forEach((emoji, index) => {
    const names = [emoji.de[0] ?? '', emoji.en[0] ?? ''].map(fold);
    const terms = [...emoji.de, ...emoji.en].map(fold);
    let score = 0;
    for (const word of words) {
      let best = 0;
      for (const name of names) {
        if (name === word) best = Math.max(best, 6);
        else if (name.startsWith(word)) best = Math.max(best, 5);
      }
      for (const term of terms) {
        if (term === word) best = Math.max(best, 4);
        else if (term.split(/[\s-]+/).some((part) => part.startsWith(word)))
          best = Math.max(best, 3);
        else if (term.includes(word)) best = Math.max(best, 1);
      }
      if (best === 0) return;
      score += best;
    }
    scored.push({ emoji, score, index });
  });
  return scored
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.emoji);
}
