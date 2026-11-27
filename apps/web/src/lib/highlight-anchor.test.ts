import { describe, expect, it } from 'vitest';
import { anchor, selectorFor } from './highlight-anchor.js';

const article = 'The cat sat on the mat. Later the cat sat on the sofa. In the end the cat slept.';

describe('highlight anchoring', () => {
  it('finds the same occurrence again by its context', () => {
    const start = article.indexOf('the cat sat', 10);
    const selector = selectorFor(article, start, start + 'the cat sat'.length);
    expect(selector.prefix.endsWith('Later ')).toBe(true);
    expect(anchor(article, selector)).toEqual({ start, end: start + 11 });
  });

  it('survives text inserted before it', () => {
    const start = article.indexOf('the sofa');
    const selector = selectorFor(article, start, start + 8);
    const changed = `Breaking news. ${article}`;
    expect(anchor(changed, selector)).toEqual({
      start: changed.indexOf('the sofa'),
      end: changed.indexOf('the sofa') + 8,
    });
  });

  it('prefers matching context over the old position', () => {
    const selector = { text: 'the cat', prefix: 'In the end ', suffix: ' slept', position: 0 };
    const found = anchor(article, selector);
    expect(article.slice(found?.start ?? 0, (found?.start ?? 0) + 20)).toBe('the cat slept.');
  });

  it('reports highlights whose text is gone', () => {
    expect(anchor(article, { text: 'the dog', prefix: '', suffix: '', position: 3 })).toBeNull();
    expect(anchor(article, { text: '', prefix: '', suffix: '', position: 0 })).toBeNull();
  });
});
