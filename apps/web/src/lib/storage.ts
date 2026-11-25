/** localStorage access that degrades gracefully when storage is unavailable (privacy mode). */
export function readStorage(key: string): string | null {
  try {
    return globalThis.localStorage.getItem(key);
  } catch {
    // Treated as "nothing stored"; callers fall back to defaults.
    return null;
  }
}

export function writeStorage(key: string, value: string): void {
  try {
    globalThis.localStorage.setItem(key, value);
  } catch {
    // Preference then only lasts for this page load; nothing else depends on it.
  }
}
