import type { CollectionSummary } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { dropPlace, keyboardPlace, placeOf, zoneAt } from './collection-move.js';

const node = (id: string, parentId: string | null, smart = false): CollectionSummary => ({
  id,
  parentId,
  name: id,
  path: id,
  memberCount: 0,
  color: null,
  icon: null,
  bookmarkCount: 0,
  smartQuery: smart ? 'x' : null,
});
// A ─ A1, A2;  B;  S (smart list)
const tree = [
  node('A', null),
  node('A1', 'A'),
  node('A2', 'A'),
  node('B', null),
  node('S', null, true),
];

describe('moving collections in the tree', () => {
  it('splits a row into before / inside / after', () => {
    expect(zoneAt(102, 100, 40)).toBe('before');
    expect(zoneAt(120, 100, 40)).toBe('inside');
    expect(zoneAt(138, 100, 40)).toBe('after');
  });

  it('computes where a drop lands', () => {
    expect(dropPlace(tree, 'B', 'A', 'before')).toEqual({ parentId: null, index: 0 });
    expect(dropPlace(tree, 'B', 'A', 'inside')).toEqual({ parentId: 'A', index: 2 });
    expect(dropPlace(tree, 'A2', 'A1', 'before')).toEqual({ parentId: 'A', index: 0 });
    expect(dropPlace(tree, 'A1', 'B', 'after')).toEqual({ parentId: null, index: 2 });
    // A smart list takes no sub-collections: after it instead.
    expect(dropPlace(tree, 'B', 'S', 'inside')).toEqual({ parentId: null, index: 2 });
    // Not onto itself or below itself.
    expect(dropPlace(tree, 'A', 'A1', 'inside')).toBeNull();
    expect(dropPlace(tree, 'A', 'A', 'after')).toBeNull();
  });

  it('moves with Alt + arrow keys', () => {
    expect(keyboardPlace(tree, 'B', 'ArrowUp')).toEqual({ parentId: null, index: 0 });
    expect(keyboardPlace(tree, 'A', 'ArrowUp')).toBeNull();
    expect(keyboardPlace(tree, 'A1', 'ArrowDown')).toEqual({ parentId: 'A', index: 1 });
    expect(keyboardPlace(tree, 'B', 'ArrowRight')).toEqual({ parentId: 'A', index: 2 });
    expect(keyboardPlace(tree, 'S', 'ArrowRight')).toEqual({ parentId: 'B', index: 0 });
    expect(keyboardPlace(tree, 'A2', 'ArrowLeft')).toEqual({ parentId: null, index: 1 });
    expect(keyboardPlace(tree, 'A', 'ArrowLeft')).toBeNull();
    expect(placeOf(tree, 'A2')).toEqual({ parentId: 'A', index: 1 });
  });
});
