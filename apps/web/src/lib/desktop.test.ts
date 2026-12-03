import { describe, expect, it } from 'vitest';
import { acceleratorFromEvent, formatAccelerator, signedInPage } from './desktop.js';

const press = (
  code: string,
  mods: Partial<Record<'meta' | 'ctrl' | 'alt' | 'shift', boolean>> = {},
) => ({
  code,
  metaKey: mods.meta ?? false,
  ctrlKey: mods.ctrl ?? false,
  altKey: mods.alt ?? false,
  shiftKey: mods.shift ?? false,
});

describe('desktop hotkeys (ADR 0083)', () => {
  it('writes the main modifier the portable way', () => {
    expect(acceleratorFromEvent(press('Space', { meta: true, shift: true }), true)).toBe(
      'CommandOrControl+Shift+Space',
    );
    expect(acceleratorFromEvent(press('Space', { ctrl: true, shift: true }), false)).toBe(
      'CommandOrControl+Shift+Space',
    );
    expect(acceleratorFromEvent(press('KeyH', { ctrl: true, alt: true }), true)).toBe(
      'Control+Alt+H',
    );
    expect(acceleratorFromEvent(press('Digit5', { meta: true }), false)).toBe('Super+5');
  });

  it('needs a modifier, except for function keys', () => {
    expect(acceleratorFromEvent(press('KeyA'), true)).toBeNull();
    expect(acceleratorFromEvent(press('F8'), false)).toBe('F8');
    expect(acceleratorFromEvent(press('ShiftLeft', { shift: true }), false)).toBeNull();
    expect(acceleratorFromEvent(press('ArrowUp', { alt: true }), false)).toBe('Alt+Up');
  });

  it('shows hotkeys the platform way', () => {
    expect(formatAccelerator('CommandOrControl+Shift+Space', true)).toBe('⌘⇧Space');
    expect(formatAccelerator('CommandOrControl+Shift+Space', false)).toBe('Ctrl+Shift+Space');
    expect(formatAccelerator('Super+Alt+K', false)).toBe('Win+Alt+K');
    expect(formatAccelerator('CommandOrControl+K', false, 'Strg')).toBe('Strg+K');
  });
});

describe('browser sign-in page', () => {
  it('escapes the translated texts', () => {
    const page = signedInPage('Done <b>', 'Close "this"');
    expect(page).toContain('Done &#60;b&#62;');
    expect(page).toContain('Close &#34;this&#34;');
    expect(page).not.toContain('<b>');
  });
});
