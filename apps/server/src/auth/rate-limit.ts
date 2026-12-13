import type { Context } from 'hono';
import type { AppEnv } from '../app.js';
import { AppError } from '../errors.js';

export interface RateLimitResult {
  allowed: boolean;
  /** Milliseconds until the current window resets. */
  retryAfterMs: number;
}

interface Window {
  count: number;
  resetAt: number;
}

/** In-memory fixed-window rate limiter (no external store needed for a single process). */
export class RateLimiter {
  private readonly windows = new Map<string, Window>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  hit(key: string): RateLimitResult {
    const now = this.now();
    this.prune(now);

    let window = this.windows.get(key);
    if (!window || window.resetAt <= now) {
      window = { count: 0, resetAt: now + this.windowMs };
      this.windows.set(key, window);
    }
    window.count += 1;
    return { allowed: window.count <= this.limit, retryAfterMs: window.resetAt - now };
  }

  /** Whether `key` may go on, without counting a hit. */
  peek(key: string): RateLimitResult {
    const now = this.now();
    const window = this.windows.get(key);
    if (!window || window.resetAt <= now) return { allowed: true, retryAfterMs: 0 };
    return { allowed: window.count < this.limit, retryAfterMs: window.resetAt - now };
  }

  reset(key: string): void {
    this.windows.delete(key);
  }

  private prune(now: number): void {
    if (this.windows.size < 10_000) return;
    for (const [key, window] of this.windows) {
      if (window.resetAt <= now) this.windows.delete(key);
    }
  }
}

/** Counts a hit for `key`; throws RATE_LIMITED (with Retry-After) when the limit is reached. */
export function enforceLimit(c: Context<AppEnv>, limiter: RateLimiter, key: string): void {
  const result = limiter.hit(key);
  if (!result.allowed) {
    c.header('Retry-After', String(Math.ceil(result.retryAfterMs / 1000)));
    throw new AppError('RATE_LIMITED', 'Too many attempts');
  }
}
