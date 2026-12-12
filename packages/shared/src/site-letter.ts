/**
 * The letter that stands for a site when it has no icon: from the site's own name, not a
 * subdomain (dict.leo.org → L, de.wikipedia.org → W, bbc.co.uk → B). An IP address has no name,
 * so the title's first letter stands in (a NAS at 192.168.1.5 titled "Synology" → S).
 */
export function siteLetter(url: string, title?: string): string {
  let host: string;
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    // Stored URLs are validated; fall back to the raw string for anything unexpected.
    host = url;
  }
  if (/^\d+(\.\d+){3}$/.test(host) || host.startsWith('[')) {
    const letter = /[\p{L}\p{N}]/u.exec(title ?? '')?.[0];
    return letter ? letter.toUpperCase() : '#';
  }
  const parts = host.split('.');
  if (parts.length < 2) return (parts[0] ?? '').charAt(0).toUpperCase() || '?';
  const tld = parts.at(-1) ?? '';
  const second = parts.at(-2) ?? '';
  // Country domains with a second level (co.uk, com.au, …).
  const name = parts.length >= 3 && tld.length === 2 && second.length <= 3 ? parts.at(-3) : second;
  return (name ?? '').charAt(0).toUpperCase() || '?';
}
