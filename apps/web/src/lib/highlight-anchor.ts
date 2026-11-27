/**
 * Text anchoring for highlights (ADR 0035): a highlight stores its quoted text, some context
 * before and after, and its offset. Re-anchoring finds the occurrence whose context matches
 * best, so highlights survive small changes of the article (e.g. after re-archiving).
 */

export const CONTEXT_LENGTH = 32;

export interface TextSelector {
  text: string;
  prefix: string;
  suffix: string;
  position: number;
}

/** The selector for the characters [start, end) of the article text. */
export function selectorFor(text: string, start: number, end: number): TextSelector {
  return {
    text: text.slice(start, end),
    prefix: text.slice(Math.max(0, start - CONTEXT_LENGTH), start),
    suffix: text.slice(end, end + CONTEXT_LENGTH),
    position: start,
  };
}

/** Number of equal characters at the end of a and b. */
function commonSuffix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n += 1;
  return n;
}

/** Number of equal characters at the start of a and b. */
function commonPrefix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n += 1;
  return n;
}

/** Where the selector's text is in `text` now, or null if it is gone. */
export function anchor(
  text: string,
  selector: TextSelector,
): { start: number; end: number } | null {
  if (selector.text === '') return null;
  let best: { start: number; score: number } | null = null;
  for (
    let index = text.indexOf(selector.text);
    index !== -1;
    index = text.indexOf(selector.text, index + 1)
  ) {
    const before = text.slice(Math.max(0, index - selector.prefix.length), index);
    const after = text.slice(
      index + selector.text.length,
      index + selector.text.length + selector.suffix.length,
    );
    // Context counts most; the old position only breaks ties between equal contexts.
    const score =
      commonSuffix(before, selector.prefix) * 1000 +
      commonPrefix(after, selector.suffix) * 1000 -
      Math.abs(index - selector.position);
    if (!best || score > best.score) best = { start: index, score };
  }
  return best ? { start: best.start, end: best.start + selector.text.length } : null;
}
