import { describe, expect, it } from 'vitest';
import { colorBucket } from './color.js';

describe('colorBucket', () => {
  it.each([
    ['#e11d48', 'red'],
    ['#f97316', 'orange'],
    ['#facc15', 'yellow'],
    ['#16a34a', 'green'],
    ['#14b8a6', 'teal'],
    ['#2563eb', 'blue'],
    ['#7c3aed', 'purple'],
    ['#ec4899', 'pink'],
    ['#7c4a1e', 'brown'],
    ['#0a0a0a', 'black'],
    ['#fafafa', 'white'],
    ['#808080', 'gray'],
  ])('%s is %s', (hex, bucket) => {
    expect(colorBucket(hex)).toBe(bucket);
  });
});
