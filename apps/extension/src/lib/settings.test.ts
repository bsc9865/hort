import { describe, expect, it } from 'vitest';
import { normalizeServerUrl, originPattern } from './settings.js';

describe('normalizeServerUrl', () => {
  it('turns what users type into an origin', () => {
    expect(normalizeServerUrl('hort.example.org')).toBe('https://hort.example.org');
    expect(normalizeServerUrl(' http://localhost:3000/library?x=1 ')).toBe('http://localhost:3000');
    expect(normalizeServerUrl('https://Hort.Example.org/')).toBe('https://hort.example.org');
  });

  it('rejects anything that is not http(s)', () => {
    expect(normalizeServerUrl('')).toBeNull();
    expect(normalizeServerUrl('ftp://example.org')).toBeNull();
    expect(normalizeServerUrl('http://')).toBeNull();
  });

  it('builds the host permission pattern', () => {
    expect(originPattern('http://localhost:3000')).toBe('http://localhost:3000/*');
  });
});
