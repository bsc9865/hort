import { describe, expect, it } from 'vitest';
import { looserQuery } from './BookmarkList.js';

describe('looserQuery (did you mean)', () => {
  it('keeps the front part of longer words', () => {
    expect(looserQuery('wikipeda')).toBe('wikip');
    expect(looserQuery(' tagesschau  wetter ')).toBe('tagess wett');
    expect(looserQuery('npm')).toBe('npm');
    expect(looserQuery('tag:news wikipeda')).toBe('tag:news wikip');
  });
});
