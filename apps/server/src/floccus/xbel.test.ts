import { describe, expect, it } from 'vitest';
import { readXbel, writeXbel, XbelError } from './xbel.js';

describe('XBEL', () => {
  it('writes and reads the same tree, escaping text', () => {
    const xml = writeXbel(
      [
        {
          kind: 'folder',
          id: 1,
          title: 'Work & <Tools>',
          children: [
            { kind: 'bookmark', id: 2, title: 'A "quote"', url: 'https://a.example/?x=1&y=2' },
          ],
        },
        { kind: 'bookmark', id: 3, title: 'Top', url: 'https://top.example/' },
      ],
      3,
    );
    expect(xml).toContain('highestId :3:');
    expect(readXbel(xml)).toEqual([
      {
        kind: 'folder',
        id: 1,
        title: 'Work & <Tools>',
        children: [
          { kind: 'bookmark', id: 2, title: 'A "quote"', url: 'https://a.example/?x=1&y=2' },
        ],
      },
      { kind: 'bookmark', id: 3, title: 'Top', url: 'https://top.example/' },
    ]);
  });

  it('rejects files that are no XBEL or lack ids', () => {
    expect(() => readXbel('{"encrypted":true}')).toThrow(XbelError);
    expect(() =>
      readXbel('<xbel version="1.0"><bookmark href="https://x.example/"/></xbel>'),
    ).toThrow(XbelError);
  });
});
