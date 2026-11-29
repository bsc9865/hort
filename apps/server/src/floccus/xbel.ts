import { DOMParser } from 'linkedom';

/** A node of the bookmarks tree exchanged with Floccus (ADR 0069). */
export type XbelNode =
  | { kind: 'folder'; id: number; title: string; children: XbelNode[] }
  | { kind: 'bookmark'; id: number; title: string; url: string };

const escapeXml = (value: string) =>
  value
    // eslint-disable-next-line no-control-regex -- XML 1.0 forbids these characters.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** XBEL 1.0 as Floccus writes it, with its "highestId" comment. */
export function writeXbel(nodes: XbelNode[], highestId: number): string {
  const lines: string[] = [];
  const walk = (list: XbelNode[], depth: number) => {
    const pad = '  '.repeat(depth);
    for (const node of list) {
      if (node.kind === 'folder') {
        lines.push(`${pad}<folder id="${String(node.id)}">`);
        lines.push(`${pad}  <title>${escapeXml(node.title)}</title>`);
        walk(node.children, depth + 1);
        lines.push(`${pad}</folder>`);
      } else {
        lines.push(
          `${pad}<bookmark href="${escapeXml(node.url)}" id="${String(node.id)}"><title>${escapeXml(node.title)}</title></bookmark>`,
        );
      }
    }
  };
  walk(nodes, 1);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE xbel PUBLIC "+//IDN python.org//DTD XML Bookmark Exchange Language 1.0//EN//XML" "http://pyxml.sourceforge.net/topics/dtds/xbel.dtd">',
    '<xbel version="1.0">',
    `<!--- highestId :${String(highestId)}: for Floccus bookmark sync browser extension -->`,
    ...lines,
    '</xbel>',
    '',
  ].join('\n');
}

export class XbelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XbelError';
  }
}

interface XmlElement {
  readonly tagName: string;
  readonly children: ArrayLike<XmlElement> & Iterable<XmlElement>;
  readonly textContent: string | null;
  getAttribute(name: string): string | null;
}

/** linkedom leaves entities in XML attribute values as they are. */
function decodeEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, '&');
}

/** Parses an uploaded XBEL file; ids are required (Floccus always writes them). */
export function readXbel(xml: string): XbelNode[] {
  if (!/<xbel[\s>]/i.test(xml)) {
    throw new XbelError('Not an XBEL file (an encrypted Floccus file cannot be read)');
  }
  const document = new DOMParser().parseFromString(xml, 'text/xml') as unknown as {
    documentElement: XmlElement | null;
  };
  const root = document.documentElement;
  if (root?.tagName.toLowerCase() !== 'xbel') throw new XbelError('Not an XBEL file');
  const titleOf = (element: XmlElement) => {
    for (const child of element.children) {
      if (child.tagName.toLowerCase() === 'title') return (child.textContent ?? '').trim();
    }
    return '';
  };
  const walk = (element: XmlElement): XbelNode[] => {
    const nodes: XbelNode[] = [];
    for (const child of element.children) {
      const tag = child.tagName.toLowerCase();
      if (tag !== 'folder' && tag !== 'bookmark') continue;
      const id = Number(child.getAttribute('id'));
      if (!Number.isInteger(id) || id <= 0)
        throw new XbelError('Every folder and bookmark needs an id');
      if (tag === 'folder') {
        nodes.push({ kind: 'folder', id, title: titleOf(child), children: walk(child) });
      } else {
        nodes.push({
          kind: 'bookmark',
          id,
          title: titleOf(child),
          url: decodeEntities(child.getAttribute('href') ?? '').trim(),
        });
      }
    }
    return nodes;
  };
  return walk(root);
}
