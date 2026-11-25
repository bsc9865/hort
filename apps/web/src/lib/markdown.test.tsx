import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Markdown } from './markdown.js';

const html = (text: string) =>
  render(<Markdown text={text} />).container.firstElementChild?.innerHTML;

describe('Markdown', () => {
  it('renders paragraphs, line breaks and inline formatting', () => {
    expect(html('Hello **bold** and *it* `x*y*`\nnext line\n\nsecond')).toBe(
      '<p>Hello <strong>bold</strong> and <em>it</em> <code class="rounded bg-bg px-1 font-mono text-[0.9em]">x*y*</code><br>next line</p><p>second</p>',
    );
  });

  it('renders lists, quotes, headings, rules and code blocks', () => {
    const out = html(
      '# Title\n- a\n- b\n  more\n\n1. one\n2. two\n\n> quoted\n\n---\n\n```\n<b>raw</b>\n```',
    );
    expect(out).toContain('<p class="font-semibold">Title</p>');
    expect(out).toContain('<ul class="list-disc pl-6"><li>a</li><li>b<br>more</li></ul>');
    expect(out).toContain('<ol class="list-decimal pl-6"><li>one</li><li>two</li></ol>');
    expect(out).toContain('<blockquote');
    expect(out).toContain('<p>quoted</p>');
    expect(out).toContain('<hr');
    expect(out).toContain('<code>&lt;b&gt;raw&lt;/b&gt;</code>');
  });

  it('links only safe URLs and opens them in a new tab', () => {
    const out = html(
      '[site](https://example.org/a) and https://x.example/p. [bad](javascript:alert(1))',
    );
    expect(out).toContain(
      '<a href="https://example.org/a" target="_blank" rel="noopener noreferrer" class="underline">site</a>',
    );
    expect(out).toContain('<a href="https://x.example/p" target="_blank"');
    expect(out).not.toContain('javascript:alert(1)"');
    expect(out).toContain('[bad](javascript:alert(1))');
  });

  it('never interprets HTML', () => {
    const out = html('<img src=x onerror=alert(1)> <script>alert(1)</script>');
    expect(out).not.toContain('<img');
    expect(out).not.toContain('<script');
    expect(out).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});
