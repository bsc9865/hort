import { describe, expect, it } from 'vitest';
import { detectLocale } from './locale.js';

describe('detectLocale', () => {
  it('prefers a stored choice', () => {
    expect(detectLocale('de', ['en-US'])).toBe('de');
  });

  it('falls back to the browser languages', () => {
    expect(detectLocale(null, ['fr-FR', 'de-AT', 'en'])).toBe('de');
  });

  it('ignores invalid stored values and unknown languages', () => {
    expect(detectLocale('xx', ['fr', 'es'])).toBe('en');
  });
});
