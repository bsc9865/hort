import { describe, expect, it } from 'vitest';
import { buildFtsQuery } from './fts.js';
import { splitHighlight } from './highlight.js';
import { normalizeSite, parseQuery, textScope } from './parse.js';

describe('parseQuery', () => {
  it('splits words and phrases', () => {
    expect(parseQuery('rust  "ham radio" cli')).toEqual({
      terms: [
        { kind: 'word', value: 'rust', negated: false },
        { kind: 'phrase', value: 'ham radio', negated: false },
        { kind: 'word', value: 'cli', negated: false },
      ],
      filters: [],
    });
  });

  it('negates words, phrases and operators', () => {
    const { terms, filters } = parseQuery('funk -kurzwelle -"short wave" -tag:contest');
    expect(terms).toEqual([
      { kind: 'word', value: 'funk', negated: false },
      { kind: 'word', value: 'kurzwelle', negated: true },
      { kind: 'phrase', value: 'short wave', negated: true },
    ]);
    expect(filters).toEqual([{ kind: 'tag', value: 'contest', negated: true }]);
  });

  it('understands every operator, case-insensitively, with quoted values', () => {
    const { filters, terms } = parseQuery(
      'TAG:"mail client" site:https://www.GitHub.com/x in:"Firma / Tools" is:Unread before:2025-01-01 after:2024-01-01',
    );
    expect(terms).toEqual([]);
    expect(filters).toEqual([
      { kind: 'tag', value: 'mail client', negated: false },
      { kind: 'site', value: 'github.com', negated: false },
      { kind: 'in', value: 'Firma / Tools', negated: false },
      { kind: 'is', value: 'unread', negated: false },
      { kind: 'before', value: new Date('2025-01-01T00:00:00Z'), negated: false },
      { kind: 'after', value: new Date('2024-01-01T00:00:00Z'), negated: false },
    ]);
    expect(parseQuery('type:NOTE -type:pdf type:unknown').filters).toEqual([
      { kind: 'type', value: 'note', negated: false },
      { kind: 'type', value: 'pdf', negated: true },
    ]);
    // An unknown type is searched as text, like every invalid operator.
    expect(parseQuery('type:unknown').terms).toHaveLength(1);
  });

  it('understands url patterns, sources and relative dates', () => {
    const now = new Date('2026-03-31T12:00:00Z');
    const day = 24 * 60 * 60 * 1000;
    const { filters, terms } = parseQuery(
      'url:GitHub.com/*/issues source:Extension -source:import before:30d after:2W before:6m after:1y source:fax',
      now,
    );
    expect(filters).toEqual([
      { kind: 'url', value: 'github.com/*/issues', negated: false },
      { kind: 'source', value: 'extension', negated: false },
      { kind: 'source', value: 'import', negated: true },
      { kind: 'before', value: new Date(now.getTime() - 30 * day), negated: false },
      { kind: 'after', value: new Date(now.getTime() - 14 * day), negated: false },
      { kind: 'before', value: new Date(now.getTime() - 180 * day), negated: false },
      { kind: 'after', value: new Date(now.getTime() - 365 * day), negated: false },
    ]);
    // An unknown source is text; so is a relative date without a unit.
    expect(terms.map((term) => term.value)).toEqual(['source:fax']);
    expect(parseQuery('before:30').terms).toHaveLength(1);
  });

  it('parses usage operators', () => {
    const now = new Date('2026-03-31T12:00:00Z');
    const day = 24 * 60 * 60 * 1000;
    const { filters, terms } = parseQuery('opened:7d -opened:6m opens:5 is:unopened opens:x', now);
    expect(filters).toEqual([
      { kind: 'opened', value: new Date(now.getTime() - 7 * day), negated: false },
      { kind: 'opened', value: new Date(now.getTime() - 180 * day), negated: true },
      { kind: 'opens', value: 5, negated: false },
      { kind: 'is', value: 'unopened', negated: false },
    ]);
    expect(terms.map((term) => term.value)).toEqual(['opens:x']);
  });

  it.each([
    [
      'unknown operators stay text',
      'foo:bar',
      [{ kind: 'word', value: 'foo:bar', negated: false }],
    ],
    [
      'invalid is: values stay text',
      'is:awesome',
      [{ kind: 'word', value: 'is:awesome', negated: false }],
    ],
    [
      'invalid dates stay text',
      'before:2024-13-40',
      [{ kind: 'word', value: 'before:2024-13-40', negated: false }],
    ],
    [
      'urls are words',
      'https://example.org/a',
      [{ kind: 'word', value: 'https://example.org/a', negated: false }],
    ],
    [
      'an unclosed quote runs to the end',
      '"ham radio',
      [{ kind: 'phrase', value: 'ham radio', negated: false }],
    ],
    [
      'a lone dash is ignored',
      'a - b',
      [
        { kind: 'word', value: 'a', negated: false },
        { kind: 'word', value: 'b', negated: false },
      ],
    ],
    ['punctuation-only tokens are ignored', '... *** ""', []],
    [
      'empty operators are ignored as text',
      'tag:',
      [{ kind: 'word', value: 'tag:', negated: false }],
    ],
  ])('%s', (_name, input, terms) => {
    expect(parseQuery(input).terms).toEqual(terms);
  });

  it('never throws on hostile input', () => {
    for (const input of [
      '"; DROP TABLE bookmarks; --',
      'NEAR(a b)',
      'a OR b AND NOT c',
      '\u0000\u0002',
      '-'.repeat(5000),
    ]) {
      expect(() => parseQuery(input)).not.toThrow();
    }
  });
});

describe('normalizeSite', () => {
  it.each([
    ['GitHub.com', 'github.com'],
    ['https://www.example.org/path?q', 'example.org'],
    ['example.org:8080', 'example.org'],
    ['sub.example.org.', 'sub.example.org'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeSite(input)).toBe(expected);
  });
});

describe('buildFtsQuery', () => {
  const terms = (input: string) => parseQuery(input).terms;

  it('limits words to the archived text or excludes it (archive:)', () => {
    const only = parseQuery('rust archive:only');
    expect(textScope(only)).toBe('archive');
    expect(buildFtsQuery(only.terms, textScope(only)).match).toBe('content : ("rust"*)');
    const no = parseQuery('rust -archive:only');
    expect(textScope(no)).toBe('metadata');
    expect(buildFtsQuery(no.terms, 'metadata').match).toBe(
      '{title tags url description note} : ("rust"*)',
    );
    expect(textScope(parseQuery('archive:maybe rust'))).toBe('all');
    expect(parseQuery('archive:maybe rust').terms.map((t) => t.value)).toEqual([
      'archive:maybe',
      'rust',
    ]);
  });

  it('matches words as prefixes and phrases exactly', () => {
    expect(buildFtsQuery(terms('rust "ham radio"')).match).toBe('("rust"* AND "ham radio")');
  });

  it('appends exclusions with NOT', () => {
    expect(buildFtsQuery(terms('funk -kurz -"short wave"')).match).toBe(
      '"funk"* NOT "kurz"* NOT "short wave"',
    );
  });

  it('handles exclusion-only queries separately', () => {
    expect(buildFtsQuery(terms('-a -b'))).toEqual({ match: null, negatedOnly: '"a"* OR "b"*' });
    expect(buildFtsQuery([])).toEqual({ match: null, negatedOnly: null });
  });

  it('turns FTS syntax in user input into plain quoted strings', () => {
    expect(buildFtsQuery(terms('say "he said ""hi"""')).match).toBe(
      '("say"* AND "he said" AND "hi")',
    );
    expect(buildFtsQuery(terms('NEAR(a OR b)')).match).toBe('("NEAR(a"* AND "OR"* AND "b)"*)');
  });
});

describe('splitHighlight', () => {
  it('splits marked text into parts', () => {
    expect(splitHighlight('a \u0002match\u0003 b')).toEqual([
      { text: 'a ', match: false },
      { text: 'match', match: true },
      { text: ' b', match: false },
    ]);
    expect(splitHighlight('<script>')).toEqual([{ text: '<script>', match: false }]);
  });
});

describe('color operator (ADR 0072)', () => {
  it('understands English and German color names, else searches the text', () => {
    expect(parseQuery('color:Blue').filters).toEqual([
      { kind: 'color', value: 'blue', negated: false },
    ]);
    expect(parseQuery('-farbe:grün').filters).toEqual([
      { kind: 'color', value: 'green', negated: true },
    ]);
    expect(parseQuery('color:plaid').filters).toEqual([]);
  });
});
