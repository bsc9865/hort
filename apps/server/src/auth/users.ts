import type { UserRow } from '@hort/db';
import type { User } from '@hort/shared';

/** Maps a database row to the public API representation (never exposes hashes or secrets). */
export function toApiUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    locale: row.locale,
    createdAt: row.createdAt.toISOString(),
  };
}
