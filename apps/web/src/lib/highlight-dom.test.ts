import { describe, expect, it } from 'vitest';
import { anchor, selectorFor } from './highlight-anchor.js';
import { plainText, rangeOffsets, wrapRange } from './highlight-dom.js';

// Leading whitespace like the server's reader HTML: a full-document parse would drop it.
const HTML = '\n<div><p>First <em>emphasized</em> words.</p><p>Second paragraph.</p></div>';

function article() {
  const container = document.createElement('div');
  container.innerHTML = HTML;
  document.body.append(container);
  const template = document.createElement('template');
  template.innerHTML = HTML;
  return { container, text: plainText(template.content) };
}

describe('highlight DOM helpers', () => {
  it('computes offsets that match the text used for anchoring', () => {
    const { container, text } = article();
    expect(plainText(container)).toBe(text);
    const em = container.querySelector('em')?.firstChild;
    const range = document.createRange();
    range.setStart(em ?? container, 0);
    range.setEnd(em ?? container, 'emphasized'.length);
    const offsets = rangeOffsets(container, range);
    expect(text.slice(offsets?.start, offsets?.end)).toBe('emphasized');
  });

  it('wraps a range spanning elements in one mark per text node', () => {
    const { container, text } = article();
    const selector = selectorFor(text, text.indexOf('emphasized'), text.indexOf(' paragraph'));
    const found = anchor(text, selector);
    wrapRange(container, found?.start ?? 0, found?.end ?? 0, {
      id: 'h1',
      color: 'blue',
      label: 'x',
    });
    const marks = [...container.querySelectorAll('mark[data-highlight="h1"]')];
    expect(marks.map((mark) => mark.textContent).join('')).toBe('emphasized words.Second');
    expect(marks.every((mark) => mark.getAttribute('data-color') === 'blue')).toBe(true);
    // The text itself is unchanged.
    expect(plainText(container)).toBe(text);
  });
});
