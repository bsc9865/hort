import { describe, expect, it } from 'vitest';
import {
  acceleratorFromEvent,
  deviceName,
  formatAccelerator,
  outsideUrl,
  signedInPage,
} from './desktop.js';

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

describe('deviceName', () => {
  it('names the session after the device', () => {
    expect(
      deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15'),
    ).toBe('Hort (iPhone)');
    expect(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) AppleWebKit/605.1.15')).toBe(
      'Hort Desktop (macOS)',
    );
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Hort Desktop (Windows)');
  });
});

describe('links outside the app', () => {
  const app = 'tauri://localhost';

  it('hands web and mail links to the system browser', () => {
    expect(outsideUrl('https://example.org/a?b=1', app)).toBe('https://example.org/a?b=1');
    expect(outsideUrl('http://nas.local:3000/', app)).toBe('http://nas.local:3000/');
    expect(outsideUrl('mailto:someone@example.org', app)).toBe('mailto:someone@example.org');
  });

  it("keeps the app's own pages and other schemes inside", () => {
    expect(outsideUrl('/library', app)).toBeNull();
    expect(outsideUrl('tauri://localhost/reader/1', app)).toBeNull();
    expect(outsideUrl('javascript:alert(1)', app)).toBeNull();
    expect(outsideUrl('blob:tauri://localhost/x', app)).toBeNull();
  });
});
