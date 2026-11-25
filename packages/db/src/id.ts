import { randomBytes } from 'node:crypto';

let lastTimestamp = -1;
let lastRandA = 0;

/**
 * Generates an RFC 9562 UUIDv7: 48-bit Unix ms timestamp + random bits.
 * IDs are time-sortable and unguessable. Within the same millisecond the 12-bit
 * `rand_a` field is incremented so IDs from one process stay strictly ordered.
 */
export function uuidv7(now: number = Date.now()): string {
  const bytes = randomBytes(16);

  let randA: number;
  if (now === lastTimestamp && lastRandA < 0xfff) {
    randA = lastRandA + 1;
  } else {
    randA = (bytes.readUInt16BE(6) & 0x0fff) >> 1; // leave headroom for increments
  }
  lastTimestamp = now;
  lastRandA = randA;

  bytes.writeUIntBE(now, 0, 6);
  bytes.writeUInt16BE(0x7000 | randA, 6); // version 7
  bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8); // RFC 4122 variant

  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
