import { describe, expect, it } from 'vitest';
import {
  base32Decode,
  base32Encode,
  generateTotpSecret,
  hotp,
  otpauthUrl,
  verifyTotp,
} from './totp.js';

// RFC 6238 appendix B test secret ("12345678901234567890") with SHA-1.
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('TOTP', () => {
  it('round-trips base32', () => {
    const data = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    expect(base32Decode(base32Encode(data))).toEqual(data);
    expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(generateTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
  });

  it('matches the RFC 4226 and RFC 6238 test vectors', () => {
    const key = Buffer.from('12345678901234567890');
    expect([0, 1, 2, 9].map((c) => hotp(key, c))).toEqual(['755224', '287082', '359152', '520489']);
    // RFC 6238: T = 59 s → 94287082, T = 1111111109 s → 07081804 (last 6 digits).
    expect(verifyTotp(RFC_SECRET, '287082', new Date(59_000), null)).toBe(1);
    expect(verifyTotp(RFC_SECRET, '081804', new Date(1_111_111_109_000), null)).toBe(37_037_036);
  });

  it('accepts one step of drift and rejects replays and garbage', () => {
    const now = new Date(1_111_111_109_000);
    const step = 37_037_036;
    const key = Buffer.from('12345678901234567890');
    expect(verifyTotp(RFC_SECRET, hotp(key, step - 1), now, null)).toBe(step - 1);
    expect(verifyTotp(RFC_SECRET, hotp(key, step + 1), now, null)).toBe(step + 1);
    expect(verifyTotp(RFC_SECRET, hotp(key, step - 2), now, null)).toBeNull();
    expect(verifyTotp(RFC_SECRET, hotp(key, step), now, step)).toBeNull();
    expect(verifyTotp(RFC_SECRET, '12345', now, null)).toBeNull();
    expect(verifyTotp(RFC_SECRET, 'abcdef', now, null)).toBeNull();
  });

  it('builds the otpauth URI', () => {
    expect(otpauthUrl('ABC', 'ada@example.org')).toBe(
      'otpauth://totp/Hort:ada%40example.org?secret=ABC&issuer=Hort&algorithm=SHA1&digits=6&period=30',
    );
  });
});
