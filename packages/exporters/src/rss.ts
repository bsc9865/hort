/** One entry of an RSS 2.0 feed. */
export interface RssItem {
  title: string;
  link: string;
  /** Stable id (not a URL): `isPermaLink="false"`. */
  guid: string;
  pubDate: Date;
  description?: string;
  categories?: string[];
}

export interface RssChannel {
  title: string;
  link: string;
  description: string;
  language?: string;
  /** URL of the feed itself (atom:link rel="self"). */
  self: string;
  items: RssItem[];
}

/** Escapes text for XML element content and attribute values; drops invalid characters. */
export function escapeXml(value: string): string {
  return (
    value
      // eslint-disable-next-line no-control-regex -- XML 1.0 forbids these characters.
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
  );
}

const tag = (name: string, value: string) => `<${name}>${escapeXml(value)}</${name}>`;

/** RSS 2.0 with atom:link self reference, as feed validators expect. */
export function toRss(channel: RssChannel): string {
  const items = channel.items.map((item) =>
    [
      '    <item>',
      `      ${tag('title', item.title || item.link)}`,
      `      ${tag('link', item.link)}`,
      `      <guid isPermaLink="false">${escapeXml(item.guid)}</guid>`,
      `      ${tag('pubDate', item.pubDate.toUTCString())}`,
      ...(item.description ? [`      ${tag('description', item.description)}`] : []),
      ...(item.categories ?? []).map((category) => `      ${tag('category', category)}`),
      '    </item>',
    ].join('\n'),
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    ${tag('title', channel.title)}`,
    `    ${tag('link', channel.link)}`,
    `    ${tag('description', channel.description)}`,
    ...(channel.language ? [`    ${tag('language', channel.language)}`] : []),
    `    <atom:link href="${escapeXml(channel.self)}" rel="self" type="application/rss+xml"/>`,
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}
