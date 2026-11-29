import { describe, expect, it } from 'vitest';
import { dominantColor } from './image-color.js';

const pixels = (...runs: [number, [number, number, number, number]][]) =>
  new Uint8ClampedArray(
    runs.flatMap(([count, rgba]) => Array.from({ length: count }, () => rgba).flat()),
  );

describe('dominantColor', () => {
  it('returns the average of the main color', () => {
    expect(dominantColor(pixels([10, [200, 20, 20, 255]], [10, [220, 40, 40, 255]]))).toBe(
      '#d21e1e',
    );
  });

  it('prefers a colorful subject over a larger gray background', () => {
    expect(dominantColor(pixels([70, [240, 240, 240, 255]], [30, [37, 99, 235, 255]]))).toBe(
      '#2563eb',
    );
  });

  it('keeps gray when the color is only a speck, and ignores transparency', () => {
    expect(dominantColor(pixels([90, [128, 128, 128, 255]], [10, [37, 99, 235, 255]]))).toBe(
      '#808080',
    );
    expect(dominantColor(pixels([50, [0, 0, 0, 0]]))).toBeNull();
  });
});
