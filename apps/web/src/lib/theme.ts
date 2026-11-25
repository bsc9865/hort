import { useSyncExternalStore } from 'react';
import { readStorage, writeStorage } from './storage.js';

export const THEMES = ['light', 'dark', 'system'] as const;
export type Theme = (typeof THEMES)[number];

/** Keep in sync with public/theme-init.js. */
export const THEME_STORAGE_KEY = 'hort.theme';

const listeners = new Set<() => void>();
const darkQuery = () => globalThis.matchMedia('(prefers-color-scheme: dark)');

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

export function getTheme(): Theme {
  const stored = readStorage(THEME_STORAGE_KEY);
  return isTheme(stored) ? stored : 'system';
}

export function resolveDark(theme: Theme, systemPrefersDark: boolean): boolean {
  return theme === 'dark' || (theme === 'system' && systemPrefersDark);
}

export function applyTheme(theme: Theme = getTheme()): void {
  document.documentElement.classList.toggle('dark', resolveDark(theme, darkQuery().matches));
}

export function setTheme(theme: Theme): void {
  writeStorage(THEME_STORAGE_KEY, theme);
  applyTheme(theme);
  for (const listener of listeners) listener();
}

/** Re-applies the theme when the OS switches between light and dark. */
export function watchSystemTheme(): () => void {
  const query = darkQuery();
  const onChange = () => {
    applyTheme();
  };
  query.addEventListener('change', onChange);
  return () => {
    query.removeEventListener('change', onChange);
  };
}

export function useTheme(): Theme {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, getTheme);
}
