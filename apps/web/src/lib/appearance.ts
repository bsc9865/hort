import { readStorage, writeStorage } from './storage.js';

/** Accent colors (ADR 0059); each meets WCAG 2.2 AA in light and dark mode. */
/** `petrol` is the default of the design (docs/DESIGN.md); `amber` was the default before. */
export const ACCENTS = ['petrol', 'amber', 'blue', 'green', 'purple', 'rose'] as const;
export type Accent = (typeof ACCENTS)[number];
export const CONTRASTS = ['normal', 'more'] as const;
export type Contrast = (typeof CONTRASTS)[number];

/** Keep in sync with public/theme-init.js. */
export const ACCENT_STORAGE_KEY = 'hort.accent';
export const CONTRAST_STORAGE_KEY = 'hort.contrast';

export function getAccent(): Accent {
  const stored = readStorage(ACCENT_STORAGE_KEY);
  return (ACCENTS as readonly (string | null)[]).includes(stored) ? (stored as Accent) : 'petrol';
}

export function getContrast(): Contrast {
  return readStorage(CONTRAST_STORAGE_KEY) === 'more' ? 'more' : 'normal';
}

/** Sets the attributes the stylesheet keys its tokens on (`data-accent`, `data-contrast`). */
export function applyAppearance(accent: Accent = getAccent(), contrast: Contrast = getContrast()) {
  const root = document.documentElement;
  if (accent === 'petrol') root.removeAttribute('data-accent');
  else root.setAttribute('data-accent', accent);
  if (contrast === 'more') root.setAttribute('data-contrast', 'more');
  else root.removeAttribute('data-contrast');
}

export function setAccent(accent: Accent): void {
  writeStorage(ACCENT_STORAGE_KEY, accent);
  applyAppearance(accent);
}

export function setContrast(contrast: Contrast): void {
  writeStorage(CONTRAST_STORAGE_KEY, contrast);
  applyAppearance(undefined, contrast);
}
