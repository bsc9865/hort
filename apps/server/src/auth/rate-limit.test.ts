import { describe, expect, it } from 'vitest';
import { RateLimiter } from './rate-limit.js';

describe('RateLimiter', () => {
  it('allows up to the limit per window and key', () => {
    let now = 0;
    const limiter = new RateLimiter(2, 1000, () => now);
    expect(limiter.hit('a').allowed).toBe(true);
    expect(limiter.hit('a').allowed).toBe(true);
    expect(limiter.hit('a')).toEqual({ allowed: false, retryAfterMs: 1000 });
    expect(limiter.hit('b').allowed).toBe(true);
    now = 400;
    expect(limiter.hit('a').retryAfterMs).toBe(600);
  });

  it('starts a new window after expiry', () => {
    let now = 0;
    const limiter = new RateLimiter(1, 1000, () => now);
    limiter.hit('a');
    expect(limiter.hit('a').allowed).toBe(false);
    now = 1000;
    expect(limiter.hit('a').allowed).toBe(true);
  });

  it('peeks without counting', () => {
    let now = 0;
    const limiter = new RateLimiter(2, 1000, () => now);
    expect(limiter.peek('a')).toEqual({ allowed: true, retryAfterMs: 0 });
    limiter.hit('a');
    expect(limiter.peek('a').allowed).toBe(true);
    expect(limiter.peek('a').allowed).toBe(true);
    limiter.hit('a');
    now = 300;
    expect(limiter.peek('a')).toEqual({ allowed: false, retryAfterMs: 700 });
    now = 1000;
    expect(limiter.peek('a').allowed).toBe(true);
  });

  it('can be reset for a key', () => {
    const limiter = new RateLimiter(1, 1000);
    limiter.hit('a');
    limiter.reset('a');
    expect(limiter.hit('a').allowed).toBe(true);
  });
});
