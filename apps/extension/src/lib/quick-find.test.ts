import { describe, expect, it } from 'vitest';
import { enteredTarget, escapeXml, searchUrl, toSuggestions } from './quick-find.js';

const server = 'https://hort.example.org';

describe('quick find helpers', () => {
  it('builds address-bar suggestions, escaped for Chrome, without repeats', () => {
    const hits = [
      { id: '1', url: 'https://a.example/?x=1&y=<2>', title: 'Tom & "Jerry"' },
      { id: '2', url: 'https://a.example/?x=1&y=<2>', title: 'Same address' },
      { id: '3', url: 'https://b.example/', title: '  ' },
    ];
    expect(toSuggestions(hits, true)).toEqual([
      {
        content: 'https://a.example/?x=1&y=<2>',
        description:
          'Tom &amp; &quot;Jerry&quot; <dim>–</dim> <url>https://a.example/?x=1&amp;y=&lt;2&gt;</url>',
      },
      {
        content: 'https://b.example/',
        description: 'https://b.example/ <dim>–</dim> <url>https://b.example/</url>',
      },
    ]);
    expect(toSuggestions(hits.slice(2), false)).toEqual([
      { content: 'https://b.example/', description: 'https://b.example/ – https://b.example/' },
    ]);
    expect(escapeXml("<a href='x'>")).toBe('&lt;a href=&apos;x&apos;&gt;');
  });

  it('opens a chosen address directly and searches anything else', () => {
    expect(enteredTarget('https://b.example/page', server)).toBe('https://b.example/page');
    expect(enteredTarget(' rust tag:cli ', server)).toBe(
      'https://hort.example.org/library?q=rust%20tag%3Acli',
    );
    expect(enteredTarget('javascript:alert(1)', server)).toBe(
      'https://hort.example.org/library?q=javascript%3Aalert(1)',
    );
    expect(enteredTarget('', server)).toBe('https://hort.example.org/library');
    expect(searchUrl(server, 'a&b')).toBe('https://hort.example.org/library?q=a%26b');
  });
});
