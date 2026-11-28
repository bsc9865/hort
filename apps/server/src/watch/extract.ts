import { Readability } from '@mozilla/readability';
import { WATCH_PARAGRAPHS_MAX } from '@hort/shared';
import { parseHTML } from 'linkedom';

interface Element {
  readonly textContent: string | null;
  querySelectorAll(selector: string): Iterable<Element>;
  remove(): void;
}
interface Doc extends Element {
  querySelector(selector: string): Element | null;
}

const BLOCKS = 'h1, h2, h3, h4, h5, h6, p, li, blockquote, pre, td, th, dt, dd, figcaption';
const PARAGRAPH_MAX = 5000;

function parse(html: string): Doc {
  return (parseHTML(html) as unknown as { document: Doc }).document;
}

const clean = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();

function blocks(root: Element): string[] {
  const out: string[] = [];
  for (const element of root.querySelectorAll(BLOCKS)) {
    const text = clean(element.textContent).slice(0, PARAGRAPH_MAX);
    // Nested blocks with the same text (li > p) count once.
    if (text !== '' && out.at(-1) !== text) out.push(text);
  }
  return out;
}

/**
 * The main text of a page as paragraphs (ADR 0055): the article Readability finds, or else the
 * text blocks of the body – without scripts, navigation, headers and footers, which change on
 * every visit (dates, counters, ads) and would report changes that are none.
 */
export function pageParagraphs(html: string): string[] {
  const document = parse(html);
  const article = new Readability(parse(html), { charThreshold: 300 }).parse();
  let paragraphs: string[] = [];
  if (article?.content) {
    paragraphs = blocks(parse(`<!DOCTYPE html><html><body>${article.content}</body></html>`));
  }
  if (paragraphs.length === 0) {
    for (const element of document.querySelectorAll(
      'script, style, noscript, template, nav, header, footer, aside, form',
    )) {
      element.remove();
    }
    const body = document.querySelector('body');
    if (body) paragraphs = blocks(body);
    if (paragraphs.length === 0 && body) {
      const text = clean(body.textContent);
      if (text) paragraphs = [text.slice(0, PARAGRAPH_MAX)];
    }
  }
  return paragraphs.slice(0, WATCH_PARAGRAPHS_MAX);
}
