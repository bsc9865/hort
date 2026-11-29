import { describe, expect, it } from 'vitest';
import { highlightMessageSchema, selectionContext } from './page-highlight.js';

describe('page highlights', () => {
  it('keeps up to 32 characters of context on each side', () => {
    const whole = `${'a'.repeat(40)}TEXT${'b'.repeat(40)}`;
    expect(selectionContext(whole, 40, 44)).toEqual({
      text: 'TEXT',
      prefix: 'a'.repeat(32),
      suffix: 'b'.repeat(32),
    });
    expect(selectionContext('xTEXTy', 1, 5)).toEqual({ text: 'TEXT', prefix: 'x', suffix: 'y' });
  });

  it('accepts only well-formed messages from the page', () => {
    expect(
      highlightMessageSchema.safeParse({ type: 'hort-highlights', url: 'https://a.example/' })
        .success,
    ).toBe(true);
    expect(
      highlightMessageSchema.safeParse({
        type: 'hort-highlight',
        url: 'nope',
        title: '',
        text: 'x',
        prefix: '',
        suffix: '',
      }).success,
    ).toBe(false);
    expect(highlightMessageSchema.safeParse({ type: 'steal-token' }).success).toBe(false);
  });
});
