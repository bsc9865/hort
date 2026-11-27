import { parseHTML } from 'linkedom';

/**
 * Allowlist sanitizer for reader-view HTML that the web app renders in its own DOM (ADR 0033).
 * Only text structure survives: no scripts, styles, forms, frames or event handlers; links only
 * to http(s)/mailto, images only as inlined data URIs (nothing loads from other sites).
 */
const ALLOWED_TAGS = new Set([
  'a',
  'abbr',
  'b',
  'blockquote',
  'br',
  'caption',
  'cite',
  'code',
  'dd',
  'del',
  'dfn',
  'div',
  'dl',
  'dt',
  'em',
  'figcaption',
  'figure',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'i',
  'img',
  'ins',
  'kbd',
  'li',
  'mark',
  'ol',
  'p',
  'pre',
  'q',
  's',
  'samp',
  'section',
  'small',
  'span',
  'strong',
  'sub',
  'sup',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'time',
  'tr',
  'u',
  'ul',
  'var',
  'article',
  'aside',
  'header',
  'footer',
  'main',
  'picture',
]);
/** Elements removed with everything inside them. */
const DROPPED_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'svg',
  'math',
  'canvas',
  'video',
  'audio',
  'source',
  'track',
  'link',
  'meta',
  'base',
  'head',
  'title',
  'dialog',
]);
const ALLOWED_ATTRIBUTES: Record<string, Set<string>> = {
  a: new Set(['href', 'title']),
  img: new Set(['src', 'alt', 'title', 'width', 'height']),
  td: new Set(['colspan', 'rowspan']),
  th: new Set(['colspan', 'rowspan', 'scope']),
  ol: new Set(['start', 'reversed']),
  time: new Set(['datetime']),
  abbr: new Set(['title']),
};

interface El {
  readonly tagName: string;
  readonly nodeType: number;
  readonly childNodes: ArrayLike<El> & Iterable<El>;
  readonly attributes: ArrayLike<{ name: string; value: string }> &
    Iterable<{ name: string; value: string }>;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  remove(): void;
  replaceWith(...nodes: El[]): void;
  textContent: string | null;
  readonly innerHTML: string;
}

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

function cleanUrl(tag: string, name: string, value: string): string | null {
  const trimmed = value.trim();
  if (tag === 'a' && name === 'href') return /^(https?:|mailto:)/i.test(trimmed) ? trimmed : null;
  if (tag === 'img' && name === 'src')
    return /^data:image\/(png|jpe?g|gif|webp|avif);/i.test(trimmed) ? trimmed : null;
  return value;
}

function clean(node: El): void {
  for (const child of [...node.childNodes]) {
    if (child.nodeType === TEXT_NODE) continue;
    if (child.nodeType !== ELEMENT_NODE) {
      child.remove(); // comments, processing instructions
      continue;
    }
    const tag = child.tagName.toLowerCase();
    if (DROPPED_TAGS.has(tag)) {
      child.remove();
      continue;
    }
    clean(child);
    if (!ALLOWED_TAGS.has(tag)) {
      // Unknown wrapper: keep its (cleaned) content, drop the element itself.
      child.replaceWith(...child.childNodes);
      continue;
    }
    const allowed = ALLOWED_ATTRIBUTES[tag];
    for (const attr of [...child.attributes]) {
      const value = allowed?.has(attr.name) ? cleanUrl(tag, attr.name, attr.value) : null;
      if (value === null) child.removeAttribute(attr.name);
    }
    if (tag === 'img' && !child.getAttribute('src')) child.remove();
    if (tag === 'a' && child.getAttribute('href')) {
      child.setAttribute('rel', 'noopener noreferrer nofollow');
      child.setAttribute('target', '_blank');
    }
  }
}

/** Sanitized HTML of an article body. */
export function sanitizeArticle(html: string): string {
  const { document } = parseHTML(`<!DOCTYPE html><html><body>${html}</body></html>`) as unknown as {
    document: { body: El };
  };
  clean(document.body);
  return document.body.innerHTML;
}

/** Splits the stored reader document into title, meta line and body (see `extractReadable`). */
export function parseReaderDocument(html: string): {
  byline: string | null;
  lang: string | null;
  body: string;
  text: string;
} {
  const { document } = parseHTML(html) as unknown as {
    document: {
      documentElement: El;
      querySelector(selector: string): El | null;
    };
  };
  const article = document.querySelector('article');
  const meta = article ? document.querySelector('article > p.meta') : null;
  const byline = meta?.textContent?.trim() ?? null;
  const heading = document.querySelector('article > h1');
  const title = heading?.textContent?.trim() ?? '';
  heading?.remove();
  meta?.remove();
  // Readability often keeps the article's own heading: the page shows the title already.
  const first = document.querySelector('article :is(h1, h2)');
  if (first && title !== '' && first.textContent?.trim() === title) first.remove();
  // Script and style text is not part of what one reads (and never rendered, see sanitizeArticle).
  for (
    let node = document.querySelector('article script, article style');
    node;
    node = document.querySelector('article script, article style')
  ) {
    node.remove();
  }
  return {
    byline: byline === '' ? null : byline,
    lang: document.documentElement.getAttribute('lang'),
    body: article?.innerHTML ?? '',
    text: article?.textContent ?? '',
  };
}
