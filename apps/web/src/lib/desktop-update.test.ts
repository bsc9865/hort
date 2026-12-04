import { describe, expect, it } from 'vitest';
import { percentOf } from './desktop-update.js';

describe('percentOf', () => {
  it('turns the downloaded bytes into a whole percentage', () => {
    expect(percentOf(0, 200)).toBe(0);
    expect(percentOf(99, 200)).toBe(49);
    expect(percentOf(200, 200)).toBe(100);
    expect(percentOf(300, 200)).toBe(100);
  });

  it('has no percentage without a known size', () => {
    expect(percentOf(100, null)).toBeNull();
    expect(percentOf(100, undefined)).toBeNull();
    expect(percentOf(100, 0)).toBeNull();
  });
});
