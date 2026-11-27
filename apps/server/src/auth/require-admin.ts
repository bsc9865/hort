import type { UserRow } from '@hort/db';
import type { Context } from 'hono';
import type { AppEnv } from '../app.js';
import { AppError } from '../errors.js';
import { requireUser } from './require-user.js';

/** Administration needs an administrator with a browser session (API tokens are refused). */
export function requireAdminSession(c: Context<AppEnv>): UserRow {
  const user = requireUser(c);
  if (user.role !== 'admin' || !c.var.session) {
    throw new AppError('FORBIDDEN', 'Administrators only, with a browser session');
  }
  return user;
}
