import { describe, expect, it } from 'vitest';
import { fold, fuzzyScore } from './fuzzy.js';

describe('fuzzyScore', () => {
  it('ranks exact, prefix, word start, substring, then gaps', () => {
    const scores = ['radio', 'radiohead', 'ham radio', 'xradio', 'random audio'].map((label) =>
      fuzzyScore('radio', label),
    );
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(fuzzyScore('rdo', 'Radio')).toBeGreaterThan(0);
    expect(fuzzyScore('radio', 'Antennas')).toBe(0);
  });

  it('needs every word and ignores case and accents', () => {
    expect(fuzzyScore('go lib', 'Go to library')).toBeGreaterThan(0);
    expect(fuzzyScore('go cockpit', 'Go to library')).toBe(0);
    expect(fuzzyScore('cafe', 'Café Lists')).toBeGreaterThan(0);
    expect(fold('Ärger')).toBe('arger');
  });

  it('uses keywords with less weight than the label', () => {
    expect(fuzzyScore('dark', 'Theme: dark')).toBeGreaterThan(fuzzyScore('dark', 'Theme', 'dark'));
    expect(fuzzyScore('night', 'Theme: dark', 'night mode')).toBeGreaterThan(0);
  });

  it('matches everything for an empty query', () => {
    expect(fuzzyScore('  ', 'anything')).toBe(1);
  });
});
