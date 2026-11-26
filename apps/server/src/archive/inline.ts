import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';

/** The few DOM parts used here (the server has no DOM types; linkedom implements them). */
interface Node {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  remove(): void;
  replaceWith(node: Node): void;
  prepend(node: Node): void;
  readonly attributes: ArrayLike<{ name: string; value: string }> &
    Iterable<{ name: string; value: string }>;
  textContent: string | null;
  readonly innerHTML: string;
  readonly outerHTML: string;
}
interface Doc {
  querySelector(selector: string): Node | null;
  querySelectorAll(selector: string): ArrayLike<Node> & Iterable<Node>;
  createElement(tag: string): Node;
  readonly documentElement: Node;
}

function parse(html: string): Doc {
  return (parseHTML(html) as unknown as { document: Doc }).document;
}

/** A response the page loaded (stylesheet, image, font), kept for inlining. */
export interface Resource {
  mimeType: string;
  body: Buffer;
}

/** Hard limit for a single-file snapshot (HTML plus inlined resources). */
export const SNAPSHOT_MAX_BYTES = 15 * 1024 * 1024;

const CSS_URL = /url\(\s*(['"]?)([^'")]+?)\1\s*\)/g;
const CSS_IMPORT = /@import\s+(?:url\(\s*)?(['"]?)([^'")\s;]+)\1\s*\)?[^;]*;/g;

/** Tracks how many bytes of data URIs still fit. */
class Budget {
  constructor(private remaining: number) {}
  take(bytes: number): boolean {
    if (bytes > this.remaining) return false;
    this.remaining -= bytes;
    return true;
  }
}

function resolve(url: string, base: string): string | null {
  try {
    return new URL(url, base).toString();
  } catch {
    // Not a URL (e.g. a broken attribute): leave it as it is.
    return null;
  }
}

function dataUri(
  resources: Map<string, Resource>,
  url: string,
  base: string,
  budget: Budget,
): string | null {
  if (url.startsWith('data:')) return url;
  const absolute = resolve(url, base);
  const resource = absolute ? resources.get(absolute) : undefined;
  if (!resource) return null;
  const encoded = `data:${resource.mimeType};base64,${resource.body.toString('base64')}`;
  return budget.take(encoded.length) ? encoded : null;
}

/** Rewrites url(…) and @import in CSS to data URIs where the resource was loaded. */
function rewriteCss(
  css: string,
  base: string,
  resources: Map<string, Resource>,
  budget: Budget,
  depth = 0,
): string {
  const withImports = css.replace(CSS_IMPORT, (match, _quote, href: string) => {
    const absolute = resolve(href, base);
    const imported = absolute ? resources.get(absolute) : undefined;
    if (!absolute || !imported || depth > 2) return '';
    return rewriteCss(imported.body.toString('utf8'), absolute, resources, budget, depth + 1);
  });
  return withImports.replace(CSS_URL, (match, _quote, url: string) => {
    if (url.startsWith('#') || url.startsWith('data:')) return match;
    const inlined = dataUri(resources, url, base, budget);
    // Not loaded or over budget: the viewer's CSP blocks the remote URL anyway.
    return inlined ? `url("${inlined}")` : 'url("")';
  });
}

/**
 * Runs in the page before serializing: absolute URLs, chosen responsive image, and everything
 * that could execute or embed foreign content removed. Returns the HTML (as a string script,
 * because the server has no DOM types).
 */
export const PREPARE_SCRIPT = `(() => {
  for (const img of document.querySelectorAll('img')) {
    if (img.currentSrc) img.setAttribute('src', img.currentSrc);
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');
    img.removeAttribute('loading');
  }
  for (const el of document.querySelectorAll('[href]')) {
    if (el.href && typeof el.href === 'string') el.setAttribute('href', el.href);
  }
  for (const el of document.querySelectorAll('img[src], input[src], video[poster]')) {
    if (el.src) el.setAttribute('src', el.src);
  }
  document.querySelectorAll('script, noscript, iframe, frame, frameset, object, embed, applet, base, picture > source, template, link[rel~="preload"], link[rel~="prefetch"], link[rel~="modulepreload"], link[rel="manifest"], meta[http-equiv]').forEach((el) => el.remove());
  for (const el of document.querySelectorAll('*')) {
    for (const attr of [...el.attributes]) {
      if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
      else if (/^\\s*javascript:/i.test(attr.value)) el.setAttribute(attr.name, '#');
    }
  }
  for (const input of document.querySelectorAll('input')) {
    if (input.type === 'password') input.value = '';
    input.setAttribute('value', input.value);
  }
  const doctype = document.doctype ? '<!DOCTYPE html>' : '';
  return doctype + document.documentElement.outerHTML;
})()`;

/**
 * Builds a self-contained HTML file: stylesheets become <style>, images, fonts and CSS
 * backgrounds become data URIs (within the size limit). Links open in a new tab when viewed.
 */
export function inlineSnapshot(
  html: string,
  pageUrl: string,
  resources: Map<string, Resource>,
): string {
  const budget = new Budget(SNAPSHOT_MAX_BYTES - Buffer.byteLength(html));
  const document = parse(html);

  for (const link of [...document.querySelectorAll('link')]) {
    const rel = (link.getAttribute('rel') ?? '').toLowerCase();
    const href = link.getAttribute('href') ?? '';
    if (rel.split(/\s+/).includes('stylesheet')) {
      const absolute = resolve(href, pageUrl);
      const css = absolute ? resources.get(absolute) : undefined;
      if (absolute && css) {
        const style = document.createElement('style');
        const media = link.getAttribute('media');
        if (media) style.setAttribute('media', media);
        style.textContent = rewriteCss(css.body.toString('utf8'), absolute, resources, budget);
        link.replaceWith(style);
      } else {
        link.remove();
      }
    } else if (rel.includes('icon')) {
      const inlined = dataUri(resources, href, pageUrl, budget);
      if (inlined) link.setAttribute('href', inlined);
      else link.remove();
    } else if (rel !== 'canonical') {
      link.remove();
    }
  }
  for (const style of document.querySelectorAll('style')) {
    style.textContent = rewriteCss(style.textContent ?? '', pageUrl, resources, budget);
  }
  for (const element of document.querySelectorAll('[style]')) {
    element.setAttribute(
      'style',
      rewriteCss(element.getAttribute('style') ?? '', pageUrl, resources, budget),
    );
  }
  for (const element of document.querySelectorAll('img[src], input[src]')) {
    const inlined = dataUri(resources, element.getAttribute('src') ?? '', pageUrl, budget);
    if (inlined) element.setAttribute('src', inlined);
  }
  for (const video of document.querySelectorAll('video[poster]')) {
    const inlined = dataUri(resources, video.getAttribute('poster') ?? '', pageUrl, budget);
    if (inlined) video.setAttribute('poster', inlined);
  }

  const head = document.querySelector('head');
  if (head) {
    const base = document.createElement('base');
    base.setAttribute('target', '_blank');
    head.prepend(base);
    const charset = document.createElement('meta');
    charset.setAttribute('charset', 'utf-8');
    head.prepend(charset);
  }
  return `<!DOCTYPE html>\n${document.documentElement.outerHTML}`;
}

export interface ReadableArticle {
  title: string;
  byline: string | null;
  siteName: string | null;
  /** Complete HTML document of the reader view. */
  html: string;
  text: string;
}

const READER_CSS = `
:root { color-scheme: light dark; }
body { margin: 0; font: 1.125rem/1.7 Georgia, 'Iowan Old Style', serif; }
article { max-width: 42rem; margin: 0 auto; padding: 2rem 1.25rem 4rem; }
h1 { font: 700 2rem/1.25 system-ui, sans-serif; margin: 0 0 .5rem; }
.meta { font: .9rem/1.4 system-ui, sans-serif; opacity: .7; margin-bottom: 2rem; }
img, video, figure { max-width: 100%; height: auto; }
pre { overflow-x: auto; }
a { color: inherit; }
`;

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Collapses whitespace for search; capped so a huge page cannot bloat the database. */
export function plainText(text: string, max = 1_000_000): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Main text of the page (Mozilla Readability); null for pages without an article. */
export function extractReadable(
  html: string,
  pageUrl: string,
  resources: Map<string, Resource>,
  lang = 'en',
): ReadableArticle | null {
  const document = parse(html);
  // Readability resolves relative links against the document's base.
  const head = document.querySelector('head');
  if (head) {
    const base = document.createElement('base');
    base.setAttribute('href', pageUrl);
    head.prepend(base);
  }
  // linkedom implements the parts of the DOM Readability needs.
  const article = new Readability(document, { charThreshold: 300 }).parse();
  if (!article?.content) return null;

  const content = parse(`<!DOCTYPE html><html><body>${article.content}</body></html>`);
  const budget = new Budget(SNAPSHOT_MAX_BYTES);
  for (const img of content.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? '';
    const inlined = dataUri(resources, src, pageUrl, budget);
    if (inlined) img.setAttribute('src', inlined);
    img.removeAttribute('srcset');
  }
  for (const element of content.querySelectorAll('*')) {
    for (const attr of [...element.attributes]) {
      if (/^on/i.test(attr.name)) element.removeAttribute(attr.name);
    }
  }
  const title = article.title?.trim() ?? '';
  const meta = [article.byline, article.siteName].filter(Boolean).join(' · ');
  const body = content.querySelector('body')?.innerHTML ?? '';
  return {
    title,
    byline: article.byline ?? null,
    siteName: article.siteName ?? null,
    text: plainText(article.textContent ?? ''),
    html: `<!DOCTYPE html>
<html lang="${escapeHtml(article.lang ?? lang)}"><head><meta charset="utf-8"><base target="_blank">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title><style>${READER_CSS}</style></head>
<body><article><h1>${escapeHtml(title)}</h1>${meta ? `<p class="meta">${escapeHtml(meta)}</p>` : ''}
${body}</article></body></html>`,
  };
}

/** Text of the whole page, for search when there is no article. */
export function bodyText(html: string): string {
  const document = parse(html);
  for (const element of document.querySelectorAll('script, style, noscript, template')) {
    element.remove();
  }
  return plainText(document.querySelector('body')?.textContent ?? '');
}
