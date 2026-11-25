import type { UserRow } from '@hort/db';
import type { Context } from 'hono';
import type { AppEnv } from '../app.js';
import { AppError } from '../errors.js';

/** The signed-in user; throws UNAUTHORIZED otherwise. */
export function requireUser(c: Context<AppEnv>): UserRow {
  const { user } = c.var;
  if (!user) throw new AppError('UNAUTHORIZED');
  return user;
}
