import { escapeXml } from '@hort/exporters';

/** OPDS 1.2 media types (https://specs.opds.io/opds-1.2). */
export const NAVIGATION_TYPE = 'application/atom+xml;profile=opds-catalog;kind=navigation';
export const ACQUISITION_TYPE = 'application/atom+xml;profile=opds-catalog;kind=acquisition';
export const OPENSEARCH_TYPE = 'application/opensearchdescription+xml';
const EPUB_TYPE = 'application/epub+zip';
const ACQUIRE = 'http://opds-spec.org/acquisition';

export interface OpdsLink {
  rel: string;
  href: string;
  type: string;
  title?: string;
}

/** A catalog entry: a sub-catalog (navigation) or a book (acquisition). */
export interface OpdsEntry {
  id: string;
  title: string;
  updated: Date;
  summary?: string;
  /** Shown as the author: for articles the site they come from. */
  author?: string;
  links: OpdsLink[];
}

export interface OpdsFeed {
  id: string;
  title: string;
  updated: Date;
  kind: 'navigation' | 'acquisition';
  /** Absolute address of the catalog root, e.g. "https://hort.example/opds". */
  root: string;
  /** Path below the root of this feed, e.g. "/recent" ("" for the root itself). */
  self: string;
  entries: OpdsEntry[];
  /** Paging: the path of the next and previous page (with query), when there is one. */
  next?: string;
  previous?: string;
}

const link = (value: OpdsLink) =>
  `<link rel="${escapeXml(value.rel)}" href="${escapeXml(value.href)}" type="${escapeXml(value.type)}"${
    value.title === undefined ? '' : ` title="${escapeXml(value.title)}"`
  }/>`;

const typeOf = (kind: OpdsFeed['kind']) =>
  kind === 'navigation' ? NAVIGATION_TYPE : ACQUISITION_TYPE;

function entry(value: OpdsEntry): string {
  return [
    '  <entry>',
    `    <id>${escapeXml(value.id)}</id>`,
    `    <title>${escapeXml(value.title)}</title>`,
    `    <updated>${value.updated.toISOString()}</updated>`,
    ...(value.author === undefined
      ? []
      : [`    <author><name>${escapeXml(value.author)}</name></author>`]),
    ...(value.summary === undefined || value.summary === ''
      ? []
      : [`    <summary type="text">${escapeXml(value.summary)}</summary>`]),
    ...value.links.map((item) => `    ${link(item)}`),
    '  </entry>',
  ].join('\n');
}

/** An OPDS 1.2 catalog feed (Atom) with absolute links, start, self, search and paging. */
export function toOpdsFeed(feed: OpdsFeed): string {
  const at = (path: string) => `${feed.root}${path}`;
  const links: OpdsLink[] = [
    { rel: 'self', href: at(feed.self), type: typeOf(feed.kind) },
    { rel: 'start', href: at(''), type: NAVIGATION_TYPE },
    { rel: 'up', href: at(''), type: NAVIGATION_TYPE },
    { rel: 'search', href: at('/search.xml'), type: OPENSEARCH_TYPE },
    // Some readers only use a search template right in the feed.
    { rel: 'search', href: at('/search?q={searchTerms}'), type: ACQUISITION_TYPE },
    ...(feed.next === undefined
      ? []
      : [{ rel: 'next', href: at(feed.next), type: ACQUISITION_TYPE }]),
    ...(feed.previous === undefined
      ? []
      : [{ rel: 'previous', href: at(feed.previous), type: ACQUISITION_TYPE }]),
  ];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:opds="http://opds-spec.org/2010/catalog">',
    `  <id>${escapeXml(feed.id)}</id>`,
    `  <title>${escapeXml(feed.title)}</title>`,
    `  <updated>${feed.updated.toISOString()}</updated>`,
    '  <author><name>Hort</name></author>',
    ...links.map((item) => `  ${link(item)}`),
    ...feed.entries.map(entry),
    '</feed>',
    '',
  ].join('\n');
}

/** An entry that opens another catalog page. */
export function navigationEntry(
  root: string,
  value: { id: string; title: string; summary?: string; path: string; updated: Date },
  kind: OpdsFeed['kind'],
): OpdsEntry {
  return {
    id: value.id,
    title: value.title,
    updated: value.updated,
    ...(value.summary === undefined ? {} : { summary: value.summary }),
    links: [{ rel: 'subsection', href: `${root}${value.path}`, type: typeOf(kind) }],
  };
}

/** An entry that downloads an e-book. */
export function bookEntry(
  root: string,
  value: {
    id: string;
    title: string;
    updated: Date;
    summary?: string;
    author?: string;
    /** Path of the EPUB download below the root. */
    path: string;
    /** The original page. */
    url?: string;
  },
): OpdsEntry {
  return {
    id: value.id,
    title: value.title,
    updated: value.updated,
    ...(value.summary === undefined ? {} : { summary: value.summary }),
    ...(value.author === undefined ? {} : { author: value.author }),
    links: [
      { rel: ACQUIRE, href: `${root}${value.path}`, type: EPUB_TYPE },
      ...(value.url === undefined
        ? []
        : [{ rel: 'alternate', href: value.url, type: 'text/html' }]),
    ],
  };
}

/** The OpenSearch description that tells readers how to search the catalog. */
export function toOpenSearch(root: string, title: string): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/">',
    `  <ShortName>${escapeXml(title)}</ShortName>`,
    `  <Description>${escapeXml(title)}</Description>`,
    '  <InputEncoding>UTF-8</InputEncoding>',
    '  <OutputEncoding>UTF-8</OutputEncoding>',
    `  <Url type="${ACQUISITION_TYPE}" template="${escapeXml(`${root}/search?q={searchTerms}`)}"/>`,
    '</OpenSearchDescription>',
    '',
  ].join('\n');
}
