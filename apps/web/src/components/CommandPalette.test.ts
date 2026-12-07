import { describe, expect, it } from 'vitest';
import { startsWithWord } from './CommandPalette.js';

describe('startsWithWord', () => {
  it('matches the start of the label or of a word in it', () => {
    expect(startsWithWord('DARC', 'darc')).toBe(true);
    expect(startsWithWord('Wetter DWD', 'dwd')).toBe(true);
    expect(startsWithWord('Arbeit / Tools', 'tools')).toBe(true);
    expect(startsWithWord('Go to cockpit', 'go to')).toBe(true);
  });

  it('does not match inside a word or with nothing typed', () => {
    expect(startsWithWord('Amateurfunk', 'funk')).toBe(false);
    expect(startsWithWord('DARC', '')).toBe(false);
  });
});
