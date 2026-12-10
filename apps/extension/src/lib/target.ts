/**
 * The browser this build is for (WXT sets it at build time). Safari lacks some APIs the other
 * browsers have – the address-bar keyword and the bookmarks (ADR 0099).
 */
export const IS_SAFARI =
  (import.meta.env as Record<string, string | undefined>).BROWSER === 'safari';
