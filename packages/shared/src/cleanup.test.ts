import { describe, expect, it } from 'vitest';
import { similarTagGroups, tagSimilarityKey } from './cleanup.js';

const tag = (id: string, name: string, count: number, parentId: string | null = null) => ({
  id,
  name,
  count,
  parentId,
});

describe('cleanup assistant', () => {
  it('folds case, accents, separators and plural s', () => {
    expect(tagSimilarityKey('Web-Dev')).toBe('webdev');
    expect(tagSimilarityKey('web devs')).toBe('webdev');
    expect(tagSimilarityKey('Café')).toBe('cafe');
    expect(tagSimilarityKey('css')).toBe('css');
    expect(tagSimilarityKey('class')).toBe('class');
    expect(tagSimilarityKey('news')).toBe('new');
  });

  it('groups similar tags under the same parent and proposes the most used one', () => {
    const groups = similarTagGroups([
      tag('a', 'JavaScript', 3),
      tag('b', 'javascript', 10),
      tag('c', 'java-script', 1),
      tag('d', 'rust', 4),
      tag('e', 'Recipes', 2),
      tag('f', 'recipe', 2),
      tag('g', 'javascript', 1, 'parent'),
    ]);
    expect(groups.map((g) => [g.target.id, g.sources.map((s) => s.id)])).toEqual([
      ['b', ['a', 'c']],
      ['f', ['e']],
    ]);
  });
});
