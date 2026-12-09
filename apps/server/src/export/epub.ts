import { randomUUID } from 'node:crypto';
import { parseHTML } from 'linkedom';
import { zipInMemory } from '../backup/zip-writer.js';

/** One article of a book: the sanitized reader view of a bookmark (ADR 0096). */
export interface EpubChapter {
  title: string;
  url: string;
  byline: string | null;
  /** Sanitized reader HTML (see `sanitizeArticle`). */
  html: string;
}

interface Node {
  readonly nodeType: number;
  readonly nodeName: string;
  readonly textContent: string | null;
  readonly childNodes: ArrayLike<Node>;
  readonly attributes?: ArrayLike<{ name: string; value: string }>;
}

const VOID = new Set(['br', 'hr', 'img', 'col', 'wbr', 'source', 'area']);
const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (text: string) => escape(text).replace(/"/g, '&quot;');

interface Image {
  file: string;
  mediaType: string;
  data: Buffer;
}

const IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};

/**
 * Well-formed XHTML for an EPUB from reader HTML: escaped text, closed void elements, only
 * `href`/`src`/`alt`/`title` attributes; embedded (data:) images become files of the book,
 * other images are dropped (an e-reader is often offline).
 */
export function toXhtml(html: string, images: Image[]): string {
  const { document } = parseHTML(`<!DOCTYPE html><html><body>${html}</body></html>`) as unknown as {
    document: { body: Node };
  };
  const walk = (node: Node): string => {
    if (node.nodeType === 3) return escape(node.textContent ?? '');
    if (node.nodeType !== 1) return '';
    const tag = node.nodeName.toLowerCase();
    const children = Array.from(node.childNodes).map(walk).join('');
    const attrs: string[] = [];
    for (const { name, value } of Array.from(node.attributes ?? [])) {
      if (tag === 'img' && name === 'src') {
        const match = /^data:(image\/[\w.+-]+);base64,(.+)$/s.exec(value);
        const ext = match ? IMAGE_TYPES[match[1] ?? ''] : undefined;
        if (!match || !ext) return '';
        const file = `images/img${String(images.length + 1)}.${ext}`;
        images.push({
          file,
          mediaType: match[1] ?? '',
          data: Buffer.from(match[2] ?? '', 'base64'),
        });
        attrs.push(`src="${file}"`);
      } else if (['href', 'alt', 'title'].includes(name)) {
        attrs.push(`${name}="${escapeAttr(value)}"`);
      }
    }
    if (tag === 'img' && !attrs.some((a) => a.startsWith('src='))) return '';
    if (tag === 'img' && !attrs.some((a) => a.startsWith('alt='))) attrs.push('alt=""');
    const open = `<${tag}${attrs.length > 0 ? ` ${attrs.join(' ')}` : ''}`;
    return VOID.has(tag) ? `${open}/>` : `${open}>${children}</${tag}>`;
  };
  return Array.from(document.body.childNodes).map(walk).join('');
}

const page = (title: string, lang: string, body: string) =>
  `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}">
<head><meta charset="utf-8"/><title>${escape(title)}</title><link rel="stylesheet" href="style.css"/></head>
<body>${body}</body>
</html>`;

const STYLE = `body{font-family:serif;line-height:1.5;margin:0 5%}h1{font-size:1.4em;line-height:1.2}
.meta{font-size:.85em;color:#555;margin-bottom:1.5em}img{max-width:100%;height:auto}
pre{white-space:pre-wrap}blockquote{margin-left:1em;padding-left:1em;border-left:3px solid #ccc}`;

/** An EPUB 3 book: one chapter per article, a table of contents, embedded images. */
export function buildEpub(options: {
  title: string;
  lang: string;
  chapters: EpubChapter[];
  now?: Date;
}): Buffer {
  const { title, lang } = options;
  const images: Image[] = [];
  const chapters = options.chapters.map((chapter, index) => {
    const file = `chapter${String(index + 1)}.xhtml`;
    const meta = [chapter.byline, chapter.url].filter(Boolean).map((part) => escape(part ?? ''));
    const body = `<article><h1>${escape(chapter.title)}</h1><p class="meta">${meta.join(' · ')}</p>${toXhtml(chapter.html, images)}</article>`;
    return { file, title: chapter.title, xhtml: page(chapter.title, lang, body) };
  });
  const modified = `${(options.now ?? new Date()).toISOString().slice(0, 19)}Z`;
  const nav = page(
    title,
    lang,
    `<nav epub:type="toc" id="toc"><h1>${escape(title)}</h1><ol>${chapters
      .map((c) => `<li><a href="${c.file}">${escape(c.title)}</a></li>`)
      .join('')}</ol></nav>`,
  );
  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="${lang}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">urn:uuid:${randomUUID()}</dc:identifier>
<dc:title>${escape(title)}</dc:title>
<dc:language>${lang}</dc:language>
<dc:creator>Hort</dc:creator>
<meta property="dcterms:modified">${modified}</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="style" href="style.css" media-type="text/css"/>
${chapters.map((c, i) => `<item id="c${String(i + 1)}" href="${c.file}" media-type="application/xhtml+xml"/>`).join('\n')}
${images.map((img, i) => `<item id="i${String(i + 1)}" href="${img.file}" media-type="${img.mediaType}"/>`).join('\n')}
</manifest>
<spine>
${chapters.map((_, i) => `<itemref idref="c${String(i + 1)}"/>`).join('\n')}
</spine>
</package>`;
  return zipInMemory([
    { name: 'mimetype', data: Buffer.from('application/epub+zip'), store: true },
    {
      name: 'META-INF/container.xml',
      data: Buffer.from(
        '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
      ),
    },
    { name: 'OEBPS/content.opf', data: Buffer.from(opf) },
    { name: 'OEBPS/nav.xhtml', data: Buffer.from(nav) },
    { name: 'OEBPS/style.css', data: Buffer.from(STYLE) },
    ...chapters.map((c) => ({ name: `OEBPS/${c.file}`, data: Buffer.from(c.xhtml) })),
    ...images.map((img) => ({ name: `OEBPS/${img.file}`, data: img.data })),
  ]);
}
