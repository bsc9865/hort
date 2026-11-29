/**
 * Search query language (see docs/search.md):
 *   words, "exact phrases", -excluded, tag:x, site:x, url:x, in:x, is:x, type:x, source:x,
 *   before:YYYY-MM-DD|30d, after:YYYY-MM-DD|7d, opened:30d, opens:N, archive:only|no, color:blue; every operator can be negated with a leading "-" and take a "quoted"
 *   value. The parser never fails: anything it does not understand is searched as text.
 */

import {
  BOOKMARK_SOURCES,
  BOOKMARK_TYPES,
  COLOR_BUCKETS,
  type BookmarkSource,
  type BookmarkType,
  type ColorBucket,
} from '@hort/shared';

/** English and German color names (the UI is bilingual). */
const COLOR_NAMES: Record<string, ColorBucket> = {
  ...Object.fromEntries(COLOR_BUCKETS.map((bucket) => [bucket, bucket])),
  grey: 'gray',
  violet: 'purple',
  rot: 'red',
  orange: 'orange',
  gelb: 'yellow',
  grün: 'green',
  gruen: 'green',
  türkis: 'teal',
  tuerkis: 'teal',
  blau: 'blue',
  lila: 'purple',
  violett: 'purple',
  rosa: 'pink',
  pink: 'pink',
  braun: 'brown',
  schwarz: 'black',
  weiß: 'white',
  weiss: 'white',
  grau: 'gray',
};

export const IS_VALUES = [
  'unread',
  'reading',
  'read',
  'pinned',
  'catalog',
  'trashed',
  'broken',
  'redirect',
  'archived',
  /** Never opened (usage tracking, ADR 0049). */
  'unopened',
  /** Has a reminder / the reminder date has come (ADR 0051). */
  'reminder',
  'due',
  /** Watched for changes / changed and not looked at yet (ADR 0055). */
  'watched',
  'changed',
] as const;
export type IsValue = (typeof IS_VALUES)[number];

export interface TextTerm {
  kind: 'word' | 'phrase';
  value: string;
  negated: boolean;
}

export type Filter =
  | { kind: 'tag'; value: string; negated: boolean }
  | { kind: 'site'; value: string; negated: boolean }
  | { kind: 'in'; value: string; negated: boolean }
  | { kind: 'is'; value: IsValue; negated: boolean }
  | { kind: 'type'; value: BookmarkType; negated: boolean }
  /** Address pattern: a part of the URL, `*` matches anything (case-insensitive). */
  | { kind: 'url'; value: string; negated: boolean }
  | { kind: 'source'; value: BookmarkSource; negated: boolean }
  | { kind: 'before' | 'after'; value: Date; negated: boolean }
  /** Opened on or after this date (`-opened:6m`: not opened for six months, or never). */
  | { kind: 'opened'; value: Date; negated: boolean }
  /** Opened at least this many times. */
  | { kind: 'opens'; value: number; negated: boolean }
  /** Where words are searched: only in archived page text, or everywhere but there. */
  | { kind: 'archive'; value: 'only' | 'no'; negated: boolean }
  /** Main color of an image (ADR 0072). */
  | { kind: 'color'; value: ColorBucket; negated: boolean };

export interface ParsedQuery {
  terms: TextTerm[];
  filters: Filter[];
}

export interface Token {
  negated: boolean;
  /** Operator name in lower case, if the token has the form `name:value`. */
  operator: string | null;
  value: string;
  quoted: boolean;
  /** The token as typed, used when it turns out not to be a valid operator. */
  raw: string;
}

/** Splits the input into tokens, honoring quotes (an unclosed quote runs to the end). */
export function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    while (i < input.length && /\s/.test(input.charAt(i))) i += 1;
    if (i >= input.length) break;
    const start = i;
    let negated = false;
    if (input.charAt(i) === '-' && i + 1 < input.length && !/\s/.test(input.charAt(i + 1))) {
      negated = true;
      i += 1;
    }
    let operator: string | null = null;
    const op = /^([a-zA-Z]+):(?=\S)/.exec(input.slice(i));
    if (op?.[1]) {
      operator = op[1].toLowerCase();
      i += op[0].length;
    }
    let value: string;
    let quoted = false;
    if (input.charAt(i) === '"') {
      quoted = true;
      const end = input.indexOf('"', i + 1);
      value = end === -1 ? input.slice(i + 1) : input.slice(i + 1, end);
      i = end === -1 ? input.length : end + 1;
    } else {
      const match = /^\S+/.exec(input.slice(i));
      value = match?.[0] ?? '';
      i += value.length;
    }
    tokens.push({ negated, operator, value: value.trim(), quoted, raw: input.slice(start, i) });
  }
  return tokens;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const UNIT_DAYS: Record<string, number> = { d: 1, w: 7, m: 30, y: 365 };

/**
 * Strict YYYY-MM-DD (UTC midnight), or an age relative to `now`: 30d, 4w, 6m, 1y (days, weeks,
 * months of 30 days, years of 365 days). Anything else is not a date.
 */
function parseDate(value: string, now: Date): Date | null {
  const relative = /^(\d{1,4})([dwmy])$/i.exec(value);
  if (relative) {
    const days = Number(relative[1]) * (UNIT_DAYS[(relative[2] ?? 'd').toLowerCase()] ?? 1);
    return new Date(now.getTime() - days * DAY_MS);
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1));
  return date.getUTCMonth() === (m ?? 1) - 1 && date.getUTCDate() === d ? date : null;
}

/** "https://www.Example.org/path" → "example.org". */
export function normalizeSite(value: string): string {
  return value
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/^www\./, '')
    .replace(/\.$/, '');
}

function toFilter(token: Token, now: Date): Filter | null {
  const { operator, value, negated } = token;
  if (!operator || value === '') return null;
  switch (operator) {
    case 'tag':
    case 'in':
      return { kind: operator, value, negated };
    case 'site': {
      const site = normalizeSite(value);
      return site ? { kind: 'site', value: site, negated } : null;
    }
    case 'is': {
      const is = value.toLowerCase();
      return (IS_VALUES as readonly string[]).includes(is)
        ? { kind: 'is', value: is as IsValue, negated }
        : null;
    }
    case 'type': {
      const type = value.toLowerCase();
      return (BOOKMARK_TYPES as readonly string[]).includes(type)
        ? { kind: 'type', value: type as BookmarkType, negated }
        : null;
    }
    case 'before':
    case 'after': {
      const date = parseDate(value, now);
      return date ? { kind: operator, value: date, negated } : null;
    }
    case 'opened': {
      const date = parseDate(value, now);
      return date ? { kind: 'opened', value: date, negated } : null;
    }
    case 'opens':
      return /^\d{1,6}$/.test(value) ? { kind: 'opens', value: Number(value), negated } : null;
    case 'url':
      return { kind: 'url', value: value.toLowerCase(), negated };
    case 'source': {
      const source = value.toLowerCase();
      return (BOOKMARK_SOURCES as readonly string[]).includes(source)
        ? { kind: 'source', value: source as BookmarkSource, negated }
        : null;
    }
    case 'archive': {
      const scope = value.toLowerCase();
      if (scope !== 'only' && scope !== 'no') return null;
      // "-archive:only" means the same as "archive:no" (and the other way round).
      const effective = negated ? (scope === 'only' ? 'no' : 'only') : scope;
      return { kind: 'archive', value: effective, negated: false };
    }
    case 'color':
    case 'farbe': {
      const bucket = COLOR_NAMES[value.toLowerCase()];
      return bucket ? { kind: 'color', value: bucket, negated } : null;
    }
    default:
      return null;
  }
}

/** `now` anchors relative dates (`before:30d`). */
export function parseQuery(input: string, now: Date = new Date()): ParsedQuery {
  const terms: TextTerm[] = [];
  const filters: Filter[] = [];
  for (const token of tokenize(input.slice(0, 1000))) {
    const filter = toFilter(token, now);
    if (filter) {
      filters.push(filter);
      continue;
    }
    // Not an operator: search the text. "name:value" without a known operator stays one word.
    const text = token.operator
      ? token.raw.replace(/^-/, '').replaceAll('"', ' ').trim()
      : token.value;
    if (!/[\p{L}\p{N}]/u.test(text)) continue;
    terms.push({
      kind: token.quoted && !token.operator ? 'phrase' : 'word',
      value: text,
      negated: token.negated,
    });
  }
  return { terms, filters };
}

export function isEmptyQuery(query: ParsedQuery): boolean {
  return query.terms.length === 0 && query.filters.length === 0;
}

/** Which FTS columns words are matched in (see `archive:`); the last filter wins. */
export function textScope(query: ParsedQuery): 'all' | 'archive' | 'metadata' {
  let scope: 'all' | 'archive' | 'metadata' = 'all';
  for (const filter of query.filters) {
    if (filter.kind === 'archive') scope = filter.value === 'only' ? 'archive' : 'metadata';
  }
  return scope;
}
