import {
  bookmarks,
  collections,
  dashboardGroups,
  dashboardItems,
  dashboardTabs,
  sql,
  tags,
  uuidv7,
  type DbExecutor,
} from '@hort/db';
import { AppError } from '../errors.js';

type IdTable =
  | typeof bookmarks
  | typeof tags
  | typeof collections
  | typeof dashboardTabs
  | typeof dashboardGroups
  | typeof dashboardItems;

/**
 * The id for something new: the client's own (ADR 0086), unless it is taken, or a fresh one.
 * Ids are unique across everyone, so a taken id is refused rather than reused.
 */
export function newId(db: DbExecutor, table: IdTable, clientId: string | undefined): string {
  if (clientId === undefined) return uuidv7();
  const taken = db.get<{ n: number }>(
    sql`select count(*) as n from ${table} where ${table.id} = ${clientId}`,
  );
  if (taken.n > 0) throw new AppError('ID_TAKEN', 'This id is already used');
  return clientId;
}
