import { describe, expect, it } from 'vitest';
import { sharedLink } from './share.js';

describe('sharedLink', () => {
  it('uses url and title as shared', () => {
    expect(sharedLink({ url: 'https://example.org/a', title: 'A' })).toEqual({
      url: 'https://example.org/a',
      title: 'A',
    });
  });

  it('finds the link in the text (many Android apps) and keeps the rest as title', () => {
    expect(sharedLink({ text: 'Great read: https://example.org/post?id=1.' })).toEqual({
      url: 'https://example.org/post?id=1',
      title: 'Great read:',
    });
    expect(sharedLink({ title: 'Shared', text: 'https://example.org/' })).toEqual({
      url: 'https://example.org/',
      title: 'Shared',
    });
  });

  it('does not use a repeated link as the title', () => {
    expect(sharedLink({ url: 'https://example.org/', text: 'https://example.org/' })).toEqual({
      url: 'https://example.org/',
      title: undefined,
    });
  });

  it('leaves the address empty when nothing looks like a link', () => {
    expect(sharedLink({ text: 'just words' })).toEqual({ url: undefined, title: 'just words' });
    expect(sharedLink({})).toEqual({ url: undefined, title: undefined });
  });
});
