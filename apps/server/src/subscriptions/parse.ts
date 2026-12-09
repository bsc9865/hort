import { DOMParser } from 'linkedom';

export interface FeedEntry {
  /** guid/id, or the link when there is none – what "seen" is remembered by. */
  key: string;
  url: string;
  title: string;
  /** Milliseconds since the epoch; 0 when the feed gives no date. */
  published: number;
}

export interface ParsedFeed {
  title: string;
  entries: FeedEntry[];
}

export class NotAFeedError extends Error {
  constructor() {
    super('This address is not an RSS or Atom feed');
    this.name = 'NotAFeedError';
  }
}

/** The parts of a DOM element used here (the server has no DOM types; linkedom provides them). */
interface Element {
  localName: string;
  textContent: string | null;
  children: ArrayLike<Element>;
  getAttribute(name: string): string | null;
}

const text = (node: Element | null | undefined) => node?.textContent?.trim() ?? '';
const firstChild = (parent: Element, name: string) =>
  Array.from(parent.children).find((child) => child.localName.toLowerCase() === name) ?? null;
const childrenNamed = (parent: Element, name: string) =>
  Array.from(parent.children).filter((child) => child.localName.toLowerCase() === name);

function absolute(href: string, base: string): string | null {
  // An empty link would resolve to the feed itself.
  if (href.trim() === '') return null;
  try {
    const url = new URL(href, base);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    // A broken link in one entry: that entry is skipped.
    return null;
  }
}

const dateOf = (value: string) => {
  const time = Date.parse(value);
  return Number.isNaN(time) ? 0 : time;
};

/**
 * RSS 2.0, RSS 1.0 (RDF) and Atom: the feed's title and its entries with a web address, newest
 * first. Relative links are resolved against the feed's address.
 */
export function parseFeed(xml: string, feedUrl: string): ParsedFeed {
  const document = new DOMParser().parseFromString(xml, 'text/xml');
  const root = document.documentElement as unknown as Element | null;
  const kind = root?.localName.toLowerCase();
  if (!root || (kind !== 'rss' && kind !== 'feed' && kind !== 'rdf')) throw new NotAFeedError();
  const entries: FeedEntry[] = [];
  let title = '';
  if (kind === 'feed') {
    title = text(firstChild(root, 'title'));
    for (const entry of childrenNamed(root, 'entry')) {
      const links = childrenNamed(entry, 'link');
      const link =
        links.find((l) => (l.getAttribute('rel') ?? 'alternate') === 'alternate') ?? links[0];
      const url = absolute(link?.getAttribute('href') ?? '', feedUrl);
      if (!url) continue;
      entries.push({
        key: text(firstChild(entry, 'id')) || url,
        url,
        title: text(firstChild(entry, 'title')),
        published: dateOf(
          text(firstChild(entry, 'published')) || text(firstChild(entry, 'updated')),
        ),
      });
    }
  } else {
    const channel = firstChild(root, 'channel') ?? root;
    title = text(firstChild(channel, 'title'));
    // RSS 2.0 has its items in the channel, RSS 1.0 next to it.
    const items = [
      ...childrenNamed(channel, 'item'),
      ...(channel === root ? [] : childrenNamed(root, 'item')),
    ];
    for (const item of items) {
      const guid = firstChild(item, 'guid');
      const guidUrl = guid?.getAttribute('isPermaLink') === 'false' ? '' : text(guid);
      const url = absolute(text(firstChild(item, 'link')) || guidUrl, feedUrl);
      if (!url) continue;
      entries.push({
        key: text(guid) || url,
        url,
        title: text(firstChild(item, 'title')),
        published: dateOf(text(firstChild(item, 'pubdate')) || text(firstChild(item, 'date'))),
      });
    }
  }
  entries.sort((a, b) => b.published - a.published);
  return { title, entries };
}
