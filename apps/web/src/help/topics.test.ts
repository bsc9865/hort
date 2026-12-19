import { describe, expect, it } from 'vitest';
import adminDe from '../../../../docs/admin-guide.de.md?raw';
import adminEn from '../../../../docs/admin-guide.md?raw';
import userDe from '../../../../docs/user-guide.de.md?raw';
import userEn from '../../../../docs/user-guide.md?raw';
import { parseGuide } from './guide.js';
import { HELP_TOPICS } from './topics.js';

const ids = (markdown: string) => new Set(parseGuide(markdown).sections.map((s) => s.id));
const SECTIONS = {
  user: { en: ids(userEn), de: ids(userDe) },
  admin: { en: ids(adminEn), de: ids(adminDe) },
};

describe('HELP_TOPICS', () => {
  it('points every help button at a section that exists in both languages', () => {
    const missing = Object.entries(HELP_TOPICS).flatMap(([name, topic]) =>
      (['en', 'de'] as const)
        .filter((lang) => !SECTIONS[topic.doc][lang].has(topic.section[lang]))
        .map((lang) => `${name} (${lang}): ${topic.doc}#${topic.section[lang]}`),
    );
    expect(missing).toEqual([]);
  });
});
