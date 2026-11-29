import { isColorful, rgbBucket, rgbHex, type Bookmark, type ColorBucket } from '@hort/shared';
import { setImageColor } from '../api/bookmarks.js';

/** A colorful hue wins over a gray background from this share of the pixels on. */
const COLORFUL_SHARE = 0.2;
const SAMPLE_SIZE = 48;

/**
 * The main color of RGBA pixel data (ADR 0072): the most frequent color name – a colorful one
 * if it covers at least a fifth of the image – as the average of its pixels.
 */
export function dominantColor(pixels: Uint8ClampedArray): string | null {
  const sums = new Map<ColorBucket, { r: number; g: number; b: number; n: number }>();
  let total = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if ((pixels[i + 3] ?? 0) < 128) continue; // transparent
    const r = pixels[i] ?? 0;
    const g = pixels[i + 1] ?? 0;
    const b = pixels[i + 2] ?? 0;
    const bucket = rgbBucket(r, g, b);
    const sum = sums.get(bucket) ?? { r: 0, g: 0, b: 0, n: 0 };
    sum.r += r;
    sum.g += g;
    sum.b += b;
    sum.n += 1;
    sums.set(bucket, sum);
    total += 1;
  }
  if (total === 0) return null;
  const ranked = [...sums.entries()].sort((x, y) => y[1].n - x[1].n);
  const colorful = ranked.find(([bucket]) => isColorful(bucket));
  const [, pick] =
    colorful && colorful[1].n >= total * COLORFUL_SHARE ? colorful : (ranked[0] ?? colorful ?? []);
  if (!pick) return null;
  return rgbHex(pick.r / pick.n, pick.g / pick.n, pick.b / pick.n);
}

/** Measures an image in the browser (scaled down on a canvas); null if it cannot be read. */
export async function measureImageColor(image: Blob): Promise<string | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(image, {
      resizeWidth: SAMPLE_SIZE,
      resizeHeight: SAMPLE_SIZE,
    });
  } catch {
    // Not an image the browser can decode (e.g. a broken file): no color.
    return null;
  }
  const canvas = new OffscreenCanvas(SAMPLE_SIZE, SAMPLE_SIZE);
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return dominantColor(context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data);
}

/** Images whose color was tried in this session (also failures: not again and again). */
const tried = new Set<string>();

/**
 * Measures the images of the list that have no color yet (older uploads, imports), one after
 * the other; true if any color was stored.
 */
export async function fillImageColors(items: Bookmark[]): Promise<boolean> {
  let stored = false;
  for (const item of items) {
    const file = item.file;
    if (item.type !== 'image' || file?.color !== null || tried.has(item.id)) continue;
    tried.add(item.id);
    const res = await fetch(file.url, { credentials: 'same-origin' });
    if (!res.ok) continue;
    const color = await measureImageColor(await res.blob());
    if (color === null) continue;
    await setImageColor(item.id, color);
    stored = true;
  }
  return stored;
}
