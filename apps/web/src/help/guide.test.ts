import { describe, expect, it } from 'vitest';
import adminDe from '../../../../docs/admin-guide.de.md?raw';
import adminEn from '../../../../docs/admin-guide.md?raw';
import userDe from '../../../../docs/user-guide.de.md?raw';
import userEn from '../../../../docs/user-guide.md?raw';
import { chapterOf, parseGuide, searchGuide, slugify } from './guide.js';

const GUIDES = {
  'user-guide.md': userEn,
  'user-guide.de.md': userDe,
  'admin-guide.md': adminEn,
  'admin-guide.de.md': adminDe,
};

describe('slugify', () => {
  it('makes the anchors GitHub makes', () => {
    expect(slugify('3. The cockpit')).toBe('3-the-cockpit');
    expect(slugify('8. Regeln: automatisch aufräumen')).toBe('8-regeln-automatisch-aufräumen');
    expect(slugify('10. AI features (optional)')).toBe('10-ai-features-optional');
    expect(slugify('Import & export')).toBe('import--export');
  });
});

describe('parseGuide', () => {
  it('splits chapters and sections, drops the table of contents', () => {
    const guide = parseGuide(
      [
        '# My guide',
        'Intro text.',
        '## Contents',
        '1. [Start](#1-start)',
        '---',
        '## 1. Start',
        'Chapter text.',
        '### Sign in',
        'Use **E-mail**.',
        '```',
        '## not a heading',
        '```',
        '## 2. More',
        '### Sign in',
      ].join('\n'),
    );
    expect(guide.title).toBe('My guide');
    expect(guide.intro).toBe('Intro text.');
    expect(guide.sections.map((s) => [s.id, s.level, s.chapter])).toEqual([
      ['1-start', 2, '1-start'],
      ['sign-in', 3, '1-start'],
      ['2-more', 2, '2-more'],
      ['sign-in-1', 3, '2-more'],
    ]);
    expect(guide.sections[1]?.body).toContain('## not a heading');
    expect(chapterOf(guide, 'sign-in').map((s) => s.id)).toEqual(['1-start', 'sign-in']);
  });

  it.each(Object.entries(GUIDES))(
    '%s: every link to a place in the guides finds it',
    (_file, text) => {
      const ids = new Map(
        Object.entries(GUIDES).map(([file, source]) => [
          file,
          new Set(parseGuide(source).sections.map((s) => s.id)),
        ]),
      );
      const guide = parseGuide(text);
      expect(guide.sections.length).toBeGreaterThan(10);
      const missing: string[] = [];
      for (const match of text.matchAll(
        /\]\(((?:\.\/)?(?:(?:user|admin)-guide(?:\.de)?\.md))?#([^)]+)\)/g,
      )) {
        const file = match[1] ?? _file;
        const anchor = decodeURI(match[2] ?? '');
        // The table of contents itself is not a section; its links must still resolve.
        if (!ids.get(file.replace(/^\.\//, ''))?.has(anchor)) missing.push(`${file}#${anchor}`);
      }
      expect(missing).toEqual([]);
    },
  );
});

describe('searchGuide', () => {
  it('finds sections by all words, titles first, ignoring case and accents', () => {
    const guide = parseGuide(userDe);
    const hits = searchGuide(guide, 'TASTENKURZEL');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]?.section.title.toLowerCase()).toContain('tastenkürzel');
    expect(searchGuide(guide, 'zzzz qqqq')).toEqual([]);
    expect(searchGuide(guide, '   ')).toEqual([]);
  });
});
