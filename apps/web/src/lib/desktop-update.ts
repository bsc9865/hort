import { useSyncExternalStore } from 'react';
import { desktop, desktopInfo, type UpdateInfo } from './desktop.js';

/**
 * Updates of the desktop app (ADR 0085). The app itself checks GitHub's release manifest and
 * installs signed packages; this module keeps what the web app shows about it.
 */
/** Where the packages can be downloaded by hand. */
export const RELEASES_URL = 'https://github.com/bsc9865/hort/releases/latest';

export interface UpdateState {
  /** Only the main window shows update notices (not the quick-find window). */
  ready: boolean;
  /** `null` until the user has answered whether the app may look for updates. */
  autoCheck: boolean | null;
  available: UpdateInfo | null;
  /** The last check (by button) found nothing newer. */
  upToDate: boolean;
  checking: boolean;
  /** Download progress in percent while installing; `null` when unknown. */
  installing: false | { percent: number | null };
  error: 'check' | 'install' | null;
}

let state: UpdateState = {
  ready: false,
  autoCheck: null,
  available: null,
  upToDate: false,
  checking: false,
  installing: false,
  error: null,
};
const listeners = new Set<() => void>();

function set(change: Partial<UpdateState>) {
  state = { ...state, ...change };
  for (const listener of listeners) listener();
}

export function useDesktopUpdate(): UpdateState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

/** Download progress as a whole percentage, or null when the size is unknown. */
export function percentOf(downloaded: number, total: number | null | undefined): number | null {
  if (!total || total <= 0) return null;
  return Math.min(100, Math.floor((downloaded / total) * 100));
}

function isUpdateInfo(value: unknown): value is UpdateInfo {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as UpdateInfo).version === 'string' &&
    typeof (value as UpdateInfo).currentVersion === 'string'
  );
}

/** Called once at the start of the main window. */
export function watchDesktopUpdates(): void {
  void desktopInfo().then((info) => {
    // Phones get updates through the store (ADR 0087).
    set({ autoCheck: info.updateCheck, ready: !info.mobile });
  });
  void desktop.listen('hort://update-available', (payload) => {
    if (isUpdateInfo(payload)) set({ available: payload, upToDate: false });
  });
  void desktop.listen('hort://update-progress', (payload) => {
    if (!state.installing || typeof payload !== 'object' || payload === null) return;
    const { downloaded, total } = payload as { downloaded: number; total: number | null };
    set({ installing: { percent: percentOf(downloaded, total) } });
  });
}

export async function setAutoCheck(enabled: boolean): Promise<void> {
  await desktop.setUpdateCheck(enabled);
  await desktopInfo(true);
  set({ autoCheck: enabled });
}

export async function checkForUpdate(): Promise<void> {
  set({ checking: true, error: null, upToDate: false });
  try {
    const found = await desktop.checkUpdate();
    set({ available: found, upToDate: !found, checking: false });
  } catch (error) {
    console.warn('Update check failed', error);
    set({ checking: false, error: 'check' });
  }
}

/** Installs the found update; the app restarts when it is done. */
export async function installUpdate(): Promise<void> {
  set({ installing: { percent: null }, error: null });
  try {
    await desktop.installUpdate();
  } catch (error) {
    console.warn('Update failed', error);
    set({ installing: false, error: 'install' });
  }
}
