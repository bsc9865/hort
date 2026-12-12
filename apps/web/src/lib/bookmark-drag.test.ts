import { describe, expect, it } from 'vitest';
import {
  BOOKMARK_DRAG_TYPE,
  draggedIds,
  isBookmarkDrag,
  readBookmarkDrag,
  writeBookmarkDrag,
} from './bookmark-drag.js';

/** The part of DataTransfer the helpers use (jsdom has none). */
function transfer(): DataTransfer {
  const store = new Map<string, string>();
  return {
    get types() {
      return [...store.keys()];
    },
    setData: (type: string, value: string) => store.set(type, value),
    getData: (type: string) => store.get(type) ?? '',
  } as unknown as DataTransfer;
}

describe('bookmark drag', () => {
  it('carries the ids and recognizes its own drags', () => {
    const data = transfer();
    expect(isBookmarkDrag(data)).toBe(false);
    writeBookmarkDrag(data, ['a', 'b']);
    expect(isBookmarkDrag(data)).toBe(true);
    expect(readBookmarkDrag(data)).toEqual(['a', 'b']);
  });

  it('ignores foreign content of the same type', () => {
    const data = transfer();
    data.setData(BOOKMARK_DRAG_TYPE, 'not json');
    expect(readBookmarkDrag(data)).toBeNull();
    data.setData(BOOKMARK_DRAG_TYPE, JSON.stringify({ ids: [] }));
    expect(readBookmarkDrag(data)).toBeNull();
  });

  it('takes the whole selection when the dragged bookmark is part of it', () => {
    expect(draggedIds('b', ['a', 'b'])).toEqual(['a', 'b']);
    expect(draggedIds('c', ['a', 'b'])).toEqual(['c']);
    expect(draggedIds('c', [])).toEqual(['c']);
  });
});
