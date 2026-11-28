import { describe, expect, it } from 'vitest';
import { diffParagraphs } from './watch.js';

describe('diffParagraphs', () => {
  it('shows added and removed paragraphs with one paragraph of context', () => {
    const before = ['a', 'b', 'c', 'd', 'e', 'f'];
    const after = ['a', 'b', 'c', 'D', 'e', 'f', 'g'];
    expect(diffParagraphs(before, after)).toEqual([
      { kind: 'same', text: '' },
      { kind: 'same', text: 'c' },
      { kind: 'added', text: 'D' },
      { kind: 'removed', text: 'd' },
      { kind: 'same', text: 'e' },
      { kind: 'same', text: 'f' },
      { kind: 'added', text: 'g' },
    ]);
  });

  it('returns only context markers for equal texts and handles empty sides', () => {
    expect(diffParagraphs(['x', 'y'], ['x', 'y'])).toEqual([{ kind: 'same', text: '' }]);
    expect(diffParagraphs([], ['new'])).toEqual([{ kind: 'added', text: 'new' }]);
    expect(diffParagraphs(['old'], [])).toEqual([{ kind: 'removed', text: 'old' }]);
  });
});
