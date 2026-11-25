import { ERROR_CODES, SUPPORTED_LOCALES } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { resources } from './index.js';

interface Tree {
  [key: string]: string | Tree;
}

function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out.set(path, value);
    else for (const [k, v] of flatten(value, path)) out.set(k, v);
  }
  return out;
}

const placeholders = (s: string) => [...s.matchAll(/{{\s*(\w+)\s*}}/g)].map((m) => m[1]).sort();

const catalogs = Object.fromEntries(
  SUPPORTED_LOCALES.map((locale) => [locale, flatten(resources[locale].translation)]),
);
const reference = flatten(resources.en.translation);

describe.each(SUPPORTED_LOCALES)('locale %s', (locale) => {
  const catalog = catalogs[locale] ?? new Map<string, string>();

  it('has exactly the same keys as the English reference', () => {
    expect([...catalog.keys()].sort()).toEqual([...reference.keys()].sort());
  });

  it('has no empty strings', () => {
    for (const [key, value] of catalog) expect(value.trim(), key).not.toBe('');
  });

  it('uses the same interpolation placeholders as English', () => {
    for (const [key, value] of reference) {
      expect(placeholders(catalog.get(key) ?? ''), key).toEqual(placeholders(value));
    }
  });

  it('translates every API error code', () => {
    for (const code of ERROR_CODES) expect(catalog.has(`errors.${code}`), code).toBe(true);
  });
});
