import { describe, expect, it } from 'vitest';
import { uuidv7 } from './id.js';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('uuidv7', () => {
  it('produces RFC 9562 version 7 UUIDs', () => {
    for (let i = 0; i < 100; i++) expect(uuidv7()).toMatch(UUID_V7);
  });

  it('encodes the timestamp in the first 48 bits', () => {
    const now = Date.UTC(2026, 10, 25, 12, 0, 0);
    const hex = uuidv7(now).replaceAll('-', '').slice(0, 12);
    expect(Number.parseInt(hex, 16)).toBe(now);
  });

  it('is strictly increasing, also within the same millisecond', () => {
    const now = Date.now();
    const ids = Array.from({ length: 500 }, (_, i) => uuidv7(now + Math.floor(i / 100)));
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
