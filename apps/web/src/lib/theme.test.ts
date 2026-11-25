import { beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_STORAGE_KEY, applyTheme, getTheme, resolveDark, setTheme } from './theme.js';

function mockSystemDark(dark: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: dark, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.classList.remove('dark');
});

describe('theme', () => {
  it.each([
    ['light', false, false],
    ['light', true, false],
    ['dark', false, true],
    ['system', true, true],
    ['system', false, false],
  ] as const)('resolveDark(%s, systemDark=%s) = %s', (theme, system, expected) => {
    expect(resolveDark(theme, system)).toBe(expected);
  });

  it('defaults to system and ignores invalid stored values', () => {
    expect(getTheme()).toBe('system');
    localStorage.setItem(THEME_STORAGE_KEY, 'neon');
    expect(getTheme()).toBe('system');
  });

  it('persists the choice and toggles the dark class', () => {
    mockSystemDark(false);
    setTheme('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement).toHaveClass('dark');
    setTheme('light');
    expect(document.documentElement).not.toHaveClass('dark');
  });

  it('follows the OS preference in system mode', () => {
    mockSystemDark(true);
    applyTheme('system');
    expect(document.documentElement).toHaveClass('dark');
  });
});
