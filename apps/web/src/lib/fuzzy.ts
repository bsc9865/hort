/** Lower case without diacritics: "Café" → "cafe", so typing without accents still matches. */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** How well one query word matches a text (higher is better), or 0 for no match. */
function wordScore(word: string, text: string): number {
  if (text === word) return 100;
  if (text.startsWith(word)) return 80;
  const index = text.indexOf(word);
  if (index > 0 && /[\s/\-_.]/.test(text.charAt(index - 1))) return 60;
  if (index > 0) return 40;
  // In order but with gaps ("gtr" → "GiTea Runner"), only for short words.
  if (word.length <= 4) {
    let position = 0;
    for (const char of word) {
      position = text.indexOf(char, position) + 1;
      if (position === 0) return 0;
    }
    return 10;
  }
  return 0;
}

/**
 * Scores `query` against a label (and extra keywords): every query word must match somewhere.
 * Returns 0 for no match; the label counts more than keywords. Empty query matches everything.
 */
export function fuzzyScore(query: string, label: string, keywords = ''): number {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return 1;
  const foldedLabel = fold(label);
  const foldedKeywords = fold(keywords);
  let total = 0;
  for (const word of words) {
    const score = Math.max(wordScore(word, foldedLabel), wordScore(word, foldedKeywords) / 2);
    if (score === 0) return 0;
    total += score;
  }
  return total;
}
