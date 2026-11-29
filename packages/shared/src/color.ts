import { z } from 'zod';

/** Color names the search understands (ADR 0072). */
export const COLOR_BUCKETS = [
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
  'brown',
  'black',
  'white',
  'gray',
] as const;
export const colorBucketSchema = z.enum(COLOR_BUCKETS);
export type ColorBucket = z.infer<typeof colorBucketSchema>;

export const hexColorSchema = z.string().regex(/^#[0-9a-f]{6}$/i);

export const setImageColorSchema = z
  .object({ color: hexColorSchema })
  .strict()
  .meta({ id: 'SetImageColor' });

/** The color name of a hex color (hue for colorful ones, lightness for grays). */
export function colorBucket(hex: string): ColorBucket {
  const value = Number.parseInt(hex.slice(1), 16);
  return rgbBucket((value >> 16) & 255, (value >> 8) & 255, value & 255);
}

/** The color name of an RGB color (0–255 per channel). */
export function rgbBucket(red: number, green: number, blue: number): ColorBucket {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = (max + min) / 2;
  const chroma = max - min;
  if (chroma < 0.12) return light < 0.2 ? 'black' : light > 0.85 ? 'white' : 'gray';
  let hue: number;
  if (max === r) hue = ((g - b) / chroma) % 6;
  else if (max === g) hue = (b - r) / chroma + 2;
  else hue = (r - g) / chroma + 4;
  hue = (hue * 60 + 360) % 360;
  if (light < 0.12) return 'black';
  if (hue < 15 || hue >= 345) return light < 0.35 && chroma < 0.5 ? 'brown' : 'red';
  if (hue < 45) return light < 0.45 ? 'brown' : 'orange';
  if (hue < 70) return light < 0.35 ? 'brown' : 'yellow';
  if (hue < 160) return 'green';
  if (hue < 195) return 'teal';
  if (hue < 255) return 'blue';
  if (hue < 290) return 'purple';
  return 'pink';
}

/** Colors that are not black, white or gray. */
export const isColorful = (bucket: ColorBucket) =>
  bucket !== 'black' && bucket !== 'white' && bucket !== 'gray';

/** "#rrggbb" of an RGB color. */
export const rgbHex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
