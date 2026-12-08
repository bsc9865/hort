import { useQuery } from '@tanstack/react-query';
import { desktopInfo, isDesktop } from './desktop.js';

export const desktopInfoKey = ['desktop-info'] as const;

/** The desktop or iPhone app's own settings and servers (ADR 0083, 0092); nothing in a browser. */
export function useDesktopInfo() {
  return useQuery({
    queryKey: desktopInfoKey,
    queryFn: () => desktopInfo(true),
    enabled: isDesktop,
    networkMode: 'always',
    // App settings, not server data: never stored with the offline cache.
    meta: { persist: false },
  });
}
