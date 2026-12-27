/**
 * Downloads in the desktop and iPhone app. Their web view (WebKit on the Mac) cannot download
 * from the app's own `hort://` address, so an `<a download>` link did nothing there; the app
 * saves the file itself instead (see apps/desktop/src-tauri/src/download.rs).
 */

/**
 * The `/api/…` address an `<a download>` link of the app points to, or null for any other.
 * `page` is the app's own address; scheme and host are compared, as `URL.origin` is `"null"`
 * for the app's `hort://` scheme.
 */
export function apiDownloadPath(anchor: HTMLAnchorElement, page: string): string | null {
  if (!anchor.hasAttribute('download')) return null;
  let url: URL;
  let app: URL;
  try {
    app = new URL(page);
    url = new URL(anchor.getAttribute('href') ?? '', app);
  } catch {
    return null;
  }
  if (url.protocol !== app.protocol || url.host !== app.host) return null;
  if (!url.pathname.startsWith('/api/')) return null;
  return url.pathname + url.search;
}
