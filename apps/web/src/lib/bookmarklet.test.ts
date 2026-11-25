import { describe, expect, it, vi } from 'vitest';
import { bookmarkletCode } from './bookmarklet.js';

describe('bookmarkletCode', () => {
  const run = (code: string, open: (url: string) => unknown) => {
    const location = { href: 'https://example.org/a?b=1&c=ü' };
    const document = { title: 'Ä & B' };
    const window = { open };
    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- runs the generated bookmarklet against stubs
    const bookmarklet = new Function(
      'location',
      'document',
      'window',
      code.replace(/^javascript:/, ''),
    ) as (...args: unknown[]) => void;
    bookmarklet(location, document, window);
    return location;
  };

  it('opens the save page with the encoded address and title', () => {
    const open = vi.fn(() => ({}));
    const code = bookmarkletCode('https://hort.example:8443');
    expect(code).toMatch(/^javascript:/);
    expect(code).not.toContain('%');
    run(code, open);
    expect(open).toHaveBeenCalledWith(
      'https://hort.example:8443/save?url=https%3A%2F%2Fexample.org%2Fa%3Fb%3D1%26c%3D%C3%BC&title=%C3%84%20%26%20B',
      'hort-save',
      'width=560,height=760',
    );
  });

  it('navigates the tab when the popup is blocked', () => {
    const location = run(bookmarkletCode('http://localhost:3000'), () => null);
    expect(location.href).toMatch(/^http:\/\/localhost:3000\/save\?url=https%3A/);
  });
});
