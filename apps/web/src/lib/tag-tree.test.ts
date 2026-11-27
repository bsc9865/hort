import type { Tag } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { filterTree, flatten, subtreeIds, tagTree } from './tag-tree.js';

const tag = (id: string, name: string, parentId: string | null = null): Tag => ({
  id,
  name,
  parentId,
  color: null,
  count: 0,
});

const tags = [
  tag('r', 'Rust', 'd'),
  tag('d', 'dev'),
  tag('t', 'TypeScript', 'd'),
  tag('a', 'Ärger'),
  tag('c', 'cargo', 'r'),
  tag('o', 'orphan', 'gone'),
];

describe('tag tree', () => {
  it('nests and sorts by name, orphans at the top level', () => {
    const paths = flatten(tagTree(tags)).map((node) => node.path);
    expect(paths).toEqual([
      'Ärger',
      'dev',
      'dev / Rust',
      'dev / Rust / cargo',
      'dev / TypeScript',
      'orphan',
    ]);
  });

  it('survives a loop in the data', () => {
    const looped = [tag('x', 'x', 'y'), tag('y', 'y', 'x'), tag('z', 'z')];
    expect(flatten(tagTree(looped)).map((node) => node.tag.id)).toEqual(['z']);
  });

  it('filters and keeps the ancestors of matches', () => {
    const paths = flatten(filterTree(tagTree(tags), 'CAR')).map((node) => node.path);
    expect(paths).toEqual(['dev', 'dev / Rust', 'dev / Rust / cargo']);
    expect(flatten(filterTree(tagTree(tags), '  '))).toHaveLength(6);
  });

  it('finds a subtree', () => {
    expect([...subtreeIds(tags, 'd')].sort()).toEqual(['c', 'd', 'r', 't']);
    expect([...subtreeIds(tags, 'c')]).toEqual(['c']);
  });
});
