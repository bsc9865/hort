import { readZip } from '@hort/importers';

/** Characters kept per book (the full-text index reads the first 200,000). */
const TEXT_MAX = 1_000_000;
export const EPUB_MIME = 'application/epub+zip';

/** An EPUB starts with an uncompressed "mimetype" entry naming its type (EPUB OCF spec). */
export function isEpub(data: Buffer): boolean {
  return (
    data.length > 58 &&
    data.readUInt32LE(0) === 0x04034b50 &&
    data.subarray(30, 58).toString('latin1') === `mimetype${EPUB_MIME}`
  );
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** Visible text of an XHTML chapter: no markup, scripts or styles; entities decoded. */
export function xhtmlText(xhtml: string): string {
  return xhtml
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<head[\s\S]*?<\/head>/i, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (match, code: string) => {
      if (code.startsWith('#x') || code.startsWith('#X')) {
        return String.fromCodePoint(Number.parseInt(code.slice(2), 16));
      }
      if (code.startsWith('#')) return String.fromCodePoint(Number.parseInt(code.slice(1), 10));
      return ENTITIES[code.toLowerCase()] ?? match;
    });
}

/** The value of an attribute in one tag (double or single quotes). */
function attr(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return match ? (match[1] ?? match[2]) : undefined;
}

/** Resolves `href` relative to the folder of `base` inside the archive. */
function resolve(base: string, href: string): string {
  const parts = base.split('/').slice(0, -1);
  for (const part of decodeURIComponent(href.split('#')[0] ?? '').split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.' && part !== '') parts.push(part);
  }
  return parts.join('/');
}

/**
 * The text of an EPUB in reading order (the package's spine), whitespace collapsed. Falls back to
 * every XHTML file in name order when the package cannot be read.
 */
export function epubText(data: Buffer): string {
  const entries = readZip(data);
  const files = new Map(entries.map((entry) => [entry.name, entry.data]));
  const read = (name: string) => files.get(name)?.toString('utf8');
  let order: string[] = [];
  const container = read('META-INF/container.xml');
  const opfPath = container
    ? attr(/<rootfile\b[^>]*>/i.exec(container)?.[0] ?? '', 'full-path')
    : undefined;
  const opf = opfPath ? read(opfPath) : undefined;
  if (opfPath && opf) {
    const manifest = new Map<string, string>();
    for (const item of opf.match(/<item\b[^>]*>/gi) ?? []) {
      const id = attr(item, 'id');
      const href = attr(item, 'href');
      if (id && href) manifest.set(id, resolve(opfPath, href));
    }
    order = (opf.match(/<itemref\b[^>]*>/gi) ?? [])
      .map((ref) => manifest.get(attr(ref, 'idref') ?? ''))
      .filter((name): name is string => name !== undefined && files.has(name));
  }
  if (order.length === 0) {
    order = [...files.keys()].filter((name) => /\.x?html?$/i.test(name)).sort();
  }
  let text = '';
  for (const name of order) {
    text += ` ${xhtmlText(read(name) ?? '')}`;
    if (text.length > TEXT_MAX * 2) break;
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX);
}
