import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

/**
 * Glue for the desktop app (ADR 0083). The app bundles this web app and passes `/api` on to
 * the user's server, so almost everything works unchanged; this module covers what differs:
 * the app's own commands, the server being unreachable, and the hotkey format.
 */
export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(command, args);
}

/** A Hort server the app knows (ADR 0092). */
export interface DesktopServer {
  id: string;
  url: string;
  name: string;
  active: boolean;
  /** Changes made without a connection that wait for this server. */
  pending: number;
}

export interface DesktopInfo {
  /** The active server's address. */
  serverUrl: string | null;
  /** Every server the app knows; the active one is marked. */
  servers: DesktopServer[];
  shortcut: string;
  defaultShortcut: string;
  autostart: boolean;
  version: string;
  /** `null` until the user has answered whether the app may look for updates (ADR 0085). */
  updateCheck: boolean | null;
  /** The iPhone app (ADR 0087): no hotkey, tray, autostart, self-updates or browser sign-in yet. */
  mobile: boolean;
}

/** A link saved by the iPhone share extension while the server was out of reach (ADR 0087). */
export interface SharedLink {
  key: string;
  id: string;
  url: string;
  title: string;
  tags: string[];
}

/** A newer version of the desktop app (ADR 0085). */
export interface UpdateInfo {
  version: string;
  currentVersion: string;
  notes: string | null;
}

/** A file the app saved in the Downloads folder; `path` is null when the server refused it. */
export interface SavedDownload {
  status: number;
  path: string | null;
  name: string | null;
  /** The server's `x-hort-*` headers. */
  headers: Record<string, string>;
}

/** Why the server could not be set (the app checks `/api/health` first). */
export type ServerError = 'invalid' | 'unreachable' | 'not_hort';

export interface TrayLabels {
  open: string;
  quickFind: string;
  autostart: string;
  quit: string;
}

export const desktop = {
  info: () => call<DesktopInfo>('desktop_info'),
  /** Resolves to the server's origin; rejects with a {@link ServerError}. */
  setServer: (url: string) => call<string>('set_server', { url }),
  /**
   * Checks and adds a server, then switches to it; the app's windows start afresh. Rejects
   * with a {@link ServerError}. A known address keeps its entry.
   */
  addServer: (url: string, name: string | null) =>
    call<Omit<DesktopServer, 'active' | 'pending'>>('add_server', { url, name }),
  /** `true` when it switched (the windows then start afresh with that server's data). */
  switchServer: (id: string) => call<boolean>('switch_server', { id }),
  renameServer: (id: string, name: string) =>
    call<Omit<DesktopServer, 'active' | 'pending'>>('rename_server', { id, name }),
  /** Signs out there if reachable and forgets its session and cache on this device. */
  removeServer: (id: string) => call<null>('remove_server', { id }),
  /** `null` restores the default; rejects with `invalid` or `taken`. */
  setShortcut: (shortcut: string | null) => call<string>('set_shortcut', { shortcut }),
  setAutostart: (enabled: boolean) => call<boolean>('set_autostart', { enabled }),
  setLabels: (labels: TrayLabels) => call<null>('set_labels', { labels }),
  hideQuick: () => call<null>('hide_quick'),
  /** Links the iPhone share extension kept while offline (ADR 0087); empty elsewhere. */
  takeSharedLinks: () => call<SharedLink[]>('take_shared_links'),
  showInMain: (path: string) => call<null>('show_in_main', { path }),
  openExternal: (url: string) => call<null>('open_external', { url }),
  setUpdateCheck: (enabled: boolean) => call<boolean>('set_update_check', { enabled }),
  /** The newer version, or null when this one is the newest. */
  checkUpdate: () => call<UpdateInfo | null>('update_check'),
  /** Installs the update found by the last check and restarts the app. */
  installUpdate: () => call<null>('update_install'),
  /** Saves `GET path` (an `/api/…` address) in the Downloads folder. */
  downloadApi: (path: string) => call<SavedDownload>('download_api', { path }),
  /** Saves bytes the page made itself in the Downloads folder. */
  async saveFile(name: string, data: Blob): Promise<SavedDownload> {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<SavedDownload>('save_file', new Uint8Array(await data.arrayBuffer()), {
      headers: { 'x-file-name': encodeURIComponent(name) },
    });
  },
  /** Shows a saved download in the Finder (Explorer, file manager). */
  revealDownload: (path: string) => call<null>('reveal_download', { path }),
  browserSignIn: (args: { challenge: string; state: string; name: string; page: string }) =>
    call<{ code: string; state: string }>('browser_sign_in', args),
  storage: {
    getItem: (key: string) => call<string | null>('cache_get', { key }),
    setItem: async (key: string, value: string) => {
      await call<null>('cache_set', { key, value });
    },
    removeItem: async (key: string) => {
      await call<null>('cache_remove', { key });
    },
  },
  async listen(event: string, handler: (payload: unknown) => void): Promise<() => void> {
    const { listen } = await import('@tauri-apps/api/event');
    return listen(event, (e) => {
      handler(e.payload);
    });
  },
};

let info: Promise<DesktopInfo> | null = null;
/** The app's settings, read once per page load (`refresh` after changing them). */
export function desktopInfo(refresh = false): Promise<DesktopInfo> {
  if (!info || refresh) info = desktop.info();
  return info;
}

// ---- server reachability --------------------------------------------------------------------

let reachable = true;
const listeners = new Set<() => void>();

function setReachable(next: boolean) {
  if (reachable === next) return;
  reachable = next;
  // Paused instead of failing: queries keep showing the last data and resume on their own.
  onlineManager.setOnline(next);
  for (const listener of listeners) listener();
}

/**
 * The app could not reach the server: show the stored state. The app checks for the server
 * itself and sends `hort://reachable` when it answers again (see {@link watchReachability}).
 */
export function reportUnreachable(): void {
  answers = false;
  setReachable(false);
}

/** The server answers (the app's own check); `reachable` follows once waiting changes are sent. */
let answers = true;

/**
 * When the server answers again: `before` runs first (the desktop app sends the changes that
 * waited, ADR 0086), then the stored queries resume.
 */
export function watchReachability(before?: () => Promise<void>): void {
  void desktop.listen('hort://reachable', () => {
    answers = true;
    void (before ? before() : Promise.resolve())
      .catch((error: unknown) => {
        console.warn('Sending the waiting changes failed', error);
      })
      .finally(() => {
        setReachable(true);
      });
  });
}

export function isServerReachable(): boolean {
  return answers;
}

export function useServerReachable(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => reachable,
  );
}

// ---- hotkeys ------------------------------------------------------------------------------

const KEY_NAMES: Record<string, string> = {
  Space: 'Space',
  Enter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Minus: '-',
  Equal: '=',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Backquote: '`',
};

interface KeyLike {
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/**
 * Turns a key press into the app's hotkey format (`CommandOrControl+Shift+Space`), or null
 * while only modifiers are held. Letters and digits need a modifier; F-keys may stand alone.
 */
export function acceleratorFromEvent(event: KeyLike, apple: boolean): string | null {
  let key: string | undefined;
  if (/^Key[A-Z]$/.test(event.code)) key = event.code.slice(3);
  else if (/^Digit[0-9]$/.test(event.code)) key = event.code.slice(5);
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(event.code)) key = event.code;
  else key = KEY_NAMES[event.code];
  if (!key) return null;
  const modifiers: string[] = [];
  // The platform's main modifier is written the portable way.
  const main = apple ? event.metaKey : event.ctrlKey;
  if (main) modifiers.push('CommandOrControl');
  if (apple && event.ctrlKey) modifiers.push('Control');
  if (!apple && event.metaKey) modifiers.push('Super');
  if (event.altKey) modifiers.push('Alt');
  if (event.shiftKey) modifiers.push('Shift');
  if (modifiers.length === 0 && !key.startsWith('F')) return null;
  return [...modifiers, key].join('+');
}

const APPLE_SYMBOLS: Record<string, string> = {
  CommandOrControl: '⌘',
  Command: '⌘',
  Control: '⌃',
  Alt: '⌥',
  Shift: '⇧',
};
/**
 * Shows a hotkey the platform's way: `⌘⇧Space` on Apple, `Ctrl+Shift+Space` elsewhere (`ctrl`
 * is the translated name of the key, e.g. "Strg").
 */
export function formatAccelerator(accelerator: string, apple: boolean, ctrl = 'Ctrl'): string {
  const names: Record<string, string> = { CommandOrControl: ctrl, Control: ctrl, Super: 'Win' };
  const parts = accelerator.split('+');
  return apple
    ? parts.map((part) => APPLE_SYMBOLS[part] ?? part).join('')
    : parts.map((part) => names[part] ?? part).join('+');
}

// ---- browser sign-in ----------------------------------------------------------------------

const randomToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return base64url(bytes);
};

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A PKCE pair (RFC 7636) and a state value for signing in through the browser. */
export async function pkcePair(): Promise<{ verifier: string; challenge: string; state: string }> {
  const verifier = randomToken();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)), state: randomToken() };
}

/** The page the browser shows after handing the sign-in to the app. */
export function signedInPage(title: string, text: string): string {
  const escape = (value: string) =>
    value.replace(/[&<>"']/g, (c) => `&#${String(c.charCodeAt(0))};`);
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escape(title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0 1rem;color:#1f2937;background:#f9fafb}
@media (prefers-color-scheme:dark){body{color:#e5e7eb;background:#111827}}main{max-width:28rem;text-align:center}</style>
</head><body><main><h1>${escape(title)}</h1><p>${escape(text)}</p></main></body></html>`;
}

/** How the app's session is named in the list of sign-ins (an iPhone's agent mentions "Mac"). */
export function deviceName(agent = navigator.userAgent): string {
  if (agent.includes('iPhone')) return 'Hort (iPhone)';
  if (agent.includes('iPad')) return 'Hort (iPad)';
  const os = agent.includes('Mac') ? 'macOS' : agent.includes('Win') ? 'Windows' : 'Linux';
  return `Hort Desktop (${os})`;
}

/** Desktop app without a server yet: everything but the setup page waits for one. */
export async function desktopNeedsServer(): Promise<boolean> {
  return isDesktop && !(await desktopInfo()).serverUrl;
}

/**
 * The address a link or `window.open` should hand to the system browser instead of the app's
 * own window: http(s) or mailto outside the app. The iPhone's web view ignores links meant for a
 * new tab (`target="_blank"`), so the app opens them itself – there and on computers alike.
 */
export function outsideUrl(href: string, appOrigin: string): string | null {
  let url: URL;
  try {
    url = new URL(href, appOrigin);
  } catch {
    return null;
  }
  if (!['http:', 'https:', 'mailto:'].includes(url.protocol)) return null;
  return url.origin === appOrigin ? null : url.href;
}

/** Sends new-tab links and `window.open` calls of the app to the system browser. */
export function openLinksOutside(): void {
  const origin = window.location.origin;
  const open = (url: string) => {
    desktop.openExternal(url).catch((error: unknown) => {
      console.warn('Link could not be opened', error);
    });
  };
  document.addEventListener(
    'click',
    (event) => {
      if (event.defaultPrevented || event.button !== 0) return;
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target !== '_blank') return;
      const url = outsideUrl(anchor.href, origin);
      if (url === null) return;
      event.preventDefault();
      open(url);
    },
    true,
  );
  const windowOpen = window.open.bind(window);
  window.open = (target?: string | URL, name?: string, features?: string) => {
    const url = target === undefined ? null : outsideUrl(String(target), origin);
    if (url === null) return windowOpen(target, name, features);
    open(url);
    return null;
  };
}
