import { BlockList, isIP, isIPv4 } from 'node:net';

/**
 * Address ranges that must never be fetched on behalf of a user (SSRF protection):
 * loopback, private networks, link-local (incl. cloud metadata 169.254.169.254),
 * carrier-grade NAT, multicast, documentation/benchmark and reserved ranges.
 */
const blocked = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  ['::', 128], // unspecified
  ['::1', 128], // loopback
  ['100::', 64], // discard
  ['2001::', 32], // Teredo (tunnels to arbitrary IPv4)
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4 (embeds IPv4)
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['fec0::', 10], // site-local (deprecated)
  ['ff00::', 8], // multicast
] as const) {
  blocked.addSubnet(network, prefix, 'ipv6');
}

/** Expands an IPv6 address into 8 hextets (handles `::` and embedded IPv4). */
function ipv6Hextets(address: string): number[] | null {
  let text = address.split('%')[0] ?? '';
  const embedded = /(\d+\.\d+\.\d+\.\d+)$/.exec(text)?.[1];
  if (embedded) {
    const [a = 0, b = 0, c = 0, d = 0] = embedded.split('.').map(Number);
    text = `${text.slice(0, -embedded.length)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head = '', tail] = text.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const missing = 8 - left.length - right.length;
  if (tail === undefined ? left.length !== 8 : missing < 0) return null;
  const parts = [...left, ...Array<string>(tail === undefined ? 0 : missing).fill('0'), ...right];
  const hextets = parts.map((p) => Number.parseInt(p, 16));
  return hextets.some((h) => Number.isNaN(h) || h < 0 || h > 0xffff) ? null : hextets;
}

/** IPv4 address embedded in IPv4-mapped (::ffff:0:0/96) or NAT64 (64:ff9b::/96) addresses. */
function embeddedIpv4(hextets: number[]): string | null {
  const [h0, h1, h2, h3, h4, h5, h6 = 0, h7 = 0] = hextets;
  const mapped = h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff;
  const nat64 = h0 === 0x64 && h1 === 0xff9b && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0;
  if (!mapped && !nat64) return null;
  return [h6 >> 8, h6 & 0xff, h7 >> 8, h7 & 0xff].join('.');
}

/** True for addresses Hort must not connect to unless private networks are allowed. */
export function isBlockedAddress(address: string): boolean {
  if (isIPv4(address)) return blocked.check(address, 'ipv4');
  if (isIP(address) !== 6) return true; // not an IP at all: refuse
  const hextets = ipv6Hextets(address);
  if (!hextets) return true;
  const ipv4 = embeddedIpv4(hextets);
  if (ipv4) return blocked.check(ipv4, 'ipv4');
  return blocked.check(address.split('%')[0] ?? address, 'ipv6');
}
