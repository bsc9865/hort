import type { TextTerm } from './parse.js';

/** Quotes a value as an FTS5 string literal (double quotes doubled) – never raw syntax. */
function ftsString(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

/**
 * Builds the FTS5 MATCH expression for the text terms. Words match as prefixes (instant
 * search: "typ" finds "TypeScript"), phrases match exactly. Returns null if there is no
 * positive term (FTS5 cannot express "everything except …"); `negatedOnly` then holds a
 * MATCH expression for the excluded terms, to be used in a NOT IN subquery.
 */
export function buildFtsQuery(
  terms: TextTerm[],
  scope: 'all' | 'archive' | 'metadata' = 'all',
): {
  match: string | null;
  negatedOnly: string | null;
} {
  // FTS5 column filters: only the archived text, or every column except it.
  const columns =
    scope === 'archive'
      ? 'content : '
      : scope === 'metadata'
        ? '{title tags url description note} : '
        : '';
  const scoped = (expression: string) => (columns ? `${columns}(${expression})` : expression);
  const toFts = (term: TextTerm) =>
    term.kind === 'phrase' ? ftsString(term.value) : `${ftsString(term.value)}*`;
  const positive = terms.filter((t) => !t.negated).map(toFts);
  const negative = terms.filter((t) => t.negated).map(toFts);
  if (positive.length === 0) {
    return {
      match: null,
      negatedOnly: negative.length > 0 ? scoped(negative.join(' OR ')) : null,
    };
  }
  const base = positive.length === 1 ? (positive[0] ?? '') : `(${positive.join(' AND ')})`;
  return { match: scoped([base, ...negative].join(' NOT ')), negatedOnly: null };
}
