import { Parser } from 'htmlparser2';

export interface IconCandidate {
  url: string;
  rel: string;
  /** Largest declared size in px (0 = unknown, Infinity = "any"/SVG). */
  size: number;
  type: string | undefined;
}

export interface PageMetadata {
  title: string | null;
  description: string | null;
  imageUrl: string | null;
  /** Ordered best first; always ends with /favicon.ico of the page's origin. */
  icons: IconCandidate[];
}

const TITLE_MAX = 500;
const DESCRIPTION_MAX = 2000;
/** Favicon size we aim for (dashboard tiles are small); larger icons are fine, smaller less so. */
const IDEAL_ICON_SIZE = 64;

function clean(value: string | undefined, max: number): string | null {
  const text = value?.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function resolveUrl(value: string | undefined, base: string): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim(), base);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    // Unparseable URLs in markup are ignored like a browser would.
    return null;
  }
}

function iconSize(sizes: string | undefined, type: string | undefined, href: string): number {
  if (type === 'image/svg+xml' || /\.svg(\?|$)/i.test(href) || sizes?.trim() === 'any') {
    return Number.POSITIVE_INFINITY;
  }
  const values = (sizes ?? '')
    .split(/\s+/)
    .map((s) => Number.parseInt(s.split(/x/i)[0] ?? '', 10))
    .filter((n) => Number.isFinite(n));
  return values.length > 0 ? Math.max(...values) : 0;
}

/** Ranks icons: closest to the ideal size from above, then unknown sizes, then smaller ones. */
function iconScore(icon: IconCandidate): number {
  if (icon.size === Number.POSITIVE_INFINITY) return 1; // SVG scales perfectly
  if (icon.size >= IDEAL_ICON_SIZE) return 2 + (icon.size - IDEAL_ICON_SIZE) / 1000;
  if (icon.size === 0) return icon.rel.includes('apple-touch-icon') ? 3 : 4;
  return 5 + (IDEAL_ICON_SIZE - icon.size) / 100;
}

/** Extracts title, description, preview image and icon candidates from an HTML document. */
export function extractMetadata(html: string, pageUrl: string): PageMetadata {
  const meta = new Map<string, string>();
  const icons: (Omit<IconCandidate, 'url'> & { href: string })[] = [];
  let base = pageUrl;
  let title = '';
  let inTitle = false;
  let done = false;

  const parser = new Parser(
    {
      onopentag(name, attrs) {
        if (done) return;
        if (name === 'title') inTitle = true;
        else if (name === 'base' && attrs.href) base = resolveUrl(attrs.href, pageUrl) ?? base;
        else if (name === 'meta') {
          const key = (attrs.property ?? attrs.name ?? attrs.itemprop)?.toLowerCase();
          if (key && attrs.content !== undefined && !meta.has(key)) meta.set(key, attrs.content);
        } else if (name === 'link' && attrs.href) {
          const rel = (attrs.rel ?? '').toLowerCase().split(/\s+/);
          if (
            rel.includes('icon') ||
            rel.includes('apple-touch-icon') ||
            rel.includes('apple-touch-icon-precomposed')
          ) {
            icons.push({
              href: attrs.href,
              rel: rel.join(' '),
              size: iconSize(attrs.sizes, attrs.type, attrs.href),
              type: attrs.type,
            });
          }
        } else if (name === 'body') {
          // Metadata lives in <head>; stop early on large documents.
          done = true;
        }
      },
      ontext(text) {
        if (inTitle && !done) title += text;
      },
      onclosetag(name) {
        if (name === 'title') inTitle = false;
        if (name === 'head') done = true;
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true },
  );
  parser.write(html);
  parser.end();

  const resolvedIcons: IconCandidate[] = icons
    .map((icon) => ({
      url: resolveUrl(icon.href, base),
      rel: icon.rel,
      size: icon.size,
      type: icon.type,
    }))
    .filter((icon): icon is IconCandidate => icon.url !== null)
    .sort((a, b) => iconScore(a) - iconScore(b));
  const fallback = new URL('/favicon.ico', pageUrl).toString();
  if (!resolvedIcons.some((icon) => icon.url === fallback)) {
    resolvedIcons.push({ url: fallback, rel: 'icon', size: 0, type: 'image/x-icon' });
  }

  return {
    title: clean(meta.get('og:title') ?? meta.get('twitter:title') ?? title, TITLE_MAX),
    description: clean(
      meta.get('og:description') ?? meta.get('twitter:description') ?? meta.get('description'),
      DESCRIPTION_MAX,
    ),
    imageUrl: resolveUrl(
      meta.get('og:image:secure_url') ??
        meta.get('og:image') ??
        meta.get('og:image:url') ??
        meta.get('twitter:image') ??
        meta.get('twitter:image:src'),
      base,
    ),
    icons: resolvedIcons,
  };
}

/**
 * Decodes an HTML body: charset from the Content-Type header, else from a <meta> tag in the
 * first 1024 bytes (HTML spec prescan), else UTF-8. Unknown labels fall back to UTF-8.
 */
export function decodeHtml(body: Buffer, contentTypeHeader: string | undefined): string {
  const fromHeader = /charset\s*=\s*["']?([\w-]+)/i.exec(contentTypeHeader ?? '')?.[1];
  const head = body.subarray(0, 1024).toString('latin1');
  const fromMeta =
    /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1] ??
    /<meta[^>]+content\s*=\s*["'][^"']*charset=([\w-]+)/i.exec(head)?.[1];
  const hasUtf8Bom = body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf;
  const label = hasUtf8Bom ? 'utf-8' : (fromHeader ?? fromMeta ?? 'utf-8');
  try {
    return new TextDecoder(label).decode(body);
  } catch {
    // Unsupported or bogus charset label: browsers fall back as well.
    return new TextDecoder('utf-8').decode(body);
  }
}
