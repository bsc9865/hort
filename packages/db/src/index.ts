export { openDatabase, type DatabaseHandle, type Db, type DbExecutor } from './client.js';
export { uuidv7 } from './id.js';
export { ensureSearchIndex, rebuildSearchIndex, type SearchIndexStatus } from './search-index.js';
export {
  CHANGE_LOG_TRIGGERS,
  changeLogTriggersPresent,
  pruneChangeLog,
  syncPrunedThrough,
} from './change-log.js';
export { ForeignKeyViolationError, MIGRATIONS_FOLDER, runMigrations } from './migrate.js';
export * from './schema.js';
// Re-exported so consumers share this package's drizzle-orm instance.
export {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  max,
  notInArray,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
