import { formatOperator } from './edit.js';
import { tokenize } from './parse.js';

/**
 * Words people try as search commands that Hort calls differently: `collection:` is `in:`.
 * Only these get a hint – an unknown `name:value` stays plain text, which is often meant (a
 * time, a note like "todo:call").
 */
const SYNONYMS: Readonly<Record<string, string>> = {
  collection: 'in',
  collections: 'in',
  folder: 'in',
  list: 'in',
  sammlung: 'in',
  ordner: 'in',
  tags: 'tag',
  label: 'tag',
  labels: 'tag',
  hashtag: 'tag',
  domain: 'site',
  host: 'site',
  website: 'site',
  seite: 'site',
  status: 'is',
  state: 'is',
  ist: 'is',
  kind: 'type',
  typ: 'type',
  since: 'after',
  nach: 'after',
  until: 'before',
  bis: 'before',
  vor: 'before',
};

export interface OperatorSuggestion {
  /** The command as typed, e.g. `collection:"YouTube-Abos"`. */
  typed: string;
  /** What Hort understands, e.g. `in:YouTube-Abos`. */
  suggested: string;
  /** The whole query with the suggestion in place of what was typed. */
  query: string;
}

/** The first command in the query that Hort knows under another name, with the fix. */
export function suggestOperator(query: string): OperatorSuggestion | null {
  const tokens = tokenize(query);
  const index = tokens.findIndex(
    (token) => token.operator !== null && token.value !== '' && token.operator in SYNONYMS,
  );
  const token = tokens[index];
  if (!token?.operator) return null;
  const suggested = formatOperator(SYNONYMS[token.operator] ?? '', token.value, token.negated);
  return {
    typed: token.raw,
    suggested,
    query: tokens.map((other, i) => (i === index ? suggested : other.raw)).join(' '),
  };
}
