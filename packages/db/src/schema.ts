import {
  BOOKMARK_SOURCES,
  BOOKMARK_STATUSES,
  BOOKMARK_TYPES,
  DEFAULT_LOCALE,
  METADATA_STATES,
  READ_STATES,
  SUPPORTED_LOCALES,
  TAG_ORIGINS,
  USER_ROLES,
} from '@hort/shared';
import { sql, type SQL } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';
import { uuidv7 } from './id.js';

// ---------- helpers ----------

const id = () =>
  text('id')
    .primaryKey()
    .$defaultFn(() => uuidv7());

/** Timestamps are stored as integer milliseconds since the Unix epoch (UTC). */
const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' });
const createdAt = () =>
  timestamp('created_at')
    .notNull()
    .$defaultFn(() => new Date());
const updatedAt = () =>
  timestamp('updated_at')
    .notNull()
    .$defaultFn(() => new Date())
    .$onUpdateFn(() => new Date());

const bool = (name: string) => integer(name, { mode: 'boolean' });

/** CHECK constraint so the database rejects values outside a shared enum. */
function oneOf(column: AnySQLiteColumn, values: readonly string[]): SQL {
  return sql`${column} in (${sql.join(
    values.map((v) => sql.raw(`'${v.replaceAll("'", "''")}'`)),
    sql`, `,
  )})`;
}

// ---------- users & sessions ----------

export const users = sqliteTable(
  'users',
  {
    id: id(),
    /** Always stored trimmed and lower-cased (see emailSchema). */
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role', { enum: USER_ROLES }).notNull().default('user'),
    locale: text('locale', { enum: SUPPORTED_LOCALES }).notNull().default(DEFAULT_LOCALE),
    settings: text('settings', { mode: 'json' })
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'`),
    totpSecret: text('totp_secret'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('users_email_unique').on(t.email),
    check('users_role_check', oneOf(t.role, USER_ROLES)),
    check('users_locale_check', oneOf(t.locale, SUPPORTED_LOCALES)),
  ],
);

export const sessions = sqliteTable(
  'sessions',
  {
    /** SHA-256 hash of the session token; the raw token only lives in the cookie. */
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    lastSeenAt: timestamp('last_seen_at')
      .notNull()
      .$defaultFn(() => new Date()),
    expiresAt: timestamp('expires_at').notNull(),
    userAgent: text('user_agent'),
  },
  (t) => [index('sessions_user_idx').on(t.userId), index('sessions_expires_idx').on(t.expiresAt)],
);

// ---------- instance ----------

/** Instance-wide settings managed by admins (key → JSON value). */
export const instanceSettings = sqliteTable('instance_settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  updatedAt: updatedAt(),
});

// ---------- assets ----------

/**
 * Content-addressed binary files (favicons, preview images, later snapshots) stored under
 * DATA_DIR/assets/<id>. The id is the SHA-256 of the content, so identical files are stored once.
 */
export const assets = sqliteTable(
  'assets',
  {
    id: text('id').primaryKey(),
    mimeType: text('mime_type').notNull(),
    size: integer('size').notNull(),
    createdAt: createdAt(),
  },
  (t) => [check('assets_size_check', sql`${t.size} >= 0`)],
);

// ---------- jobs ----------

export const JOB_STATUSES = ['queued', 'running', 'done', 'failed'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** Durable background job queue (see packages/jobs). */
export const jobs = sqliteTable(
  'jobs',
  {
    id: id(),
    type: text('type').notNull(),
    payload: text('payload', { mode: 'json' }).$type<unknown>().notNull(),
    status: text('status', { enum: JOB_STATUSES }).notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    /** Higher runs first; interactive work (0) before bulk work like imports (negative). */
    priority: integer('priority').notNull().default(0),
    /** Earliest time the job may run (used for delays and retry backoff). */
    runAt: timestamp('run_at')
      .notNull()
      .$defaultFn(() => new Date()),
    lockedAt: timestamp('locked_at'),
    /** Optional key; at most one queued/running job per key (e.g. one metadata fetch per bookmark). */
    dedupeKey: text('dedupe_key'),
    lastError: text('last_error'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('jobs_claim_idx').on(t.status, t.priority, t.runAt),
    uniqueIndex('jobs_dedupe_key_active_unique')
      .on(t.dedupeKey)
      .where(sql`${t.status} in ('queued', 'running') and ${t.dedupeKey} is not null`),
    check('jobs_status_check', oneOf(t.status, JOB_STATUSES)),
    check('jobs_attempts_check', sql`${t.attempts} >= 0 and ${t.maxAttempts} >= 1`),
  ],
);

// ---------- bookmarks ----------

export const bookmarks = sqliteTable(
  'bookmarks',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    /** Canonical form used for duplicate detection. */
    normalizedUrl: text('normalized_url').notNull(),
    title: text('title').notNull().default(''),
    description: text('description').notNull().default(''),
    /** Markdown. */
    note: text('note').notNull().default(''),
    faviconAssetId: text('favicon').references(() => assets.id, { onDelete: 'set null' }),
    previewImageAssetId: text('preview_image').references(() => assets.id, {
      onDelete: 'set null',
    }),
    /** Background fetch of favicon, preview image and missing title/description. */
    metadataState: text('metadata_state', { enum: METADATA_STATES }).notNull().default('pending'),
    type: text('type', { enum: BOOKMARK_TYPES }).notNull().default('link'),
    status: text('status', { enum: BOOKMARK_STATUSES }).notNull().default('active'),
    readState: text('read_state', { enum: READ_STATES }).notNull().default('unread'),
    pinned: bool('pinned').notNull().default(false),
    source: text('source', { enum: BOOKMARK_SOURCES }).notNull().default('api'),
    openCount: integer('open_count').notNull().default(0),
    lastOpenedAt: timestamp('last_opened_at'),
    /** When the bookmark was moved to the trash (for auto-empty). */
    trashedAt: timestamp('trashed_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('bookmarks_user_status_created_idx').on(t.userId, t.status, t.createdAt),
    index('bookmarks_user_normalized_url_idx').on(t.userId, t.normalizedUrl),
    check('bookmarks_type_check', oneOf(t.type, BOOKMARK_TYPES)),
    check('bookmarks_status_check', oneOf(t.status, BOOKMARK_STATUSES)),
    check('bookmarks_read_state_check', oneOf(t.readState, READ_STATES)),
    check('bookmarks_source_check', oneOf(t.source, BOOKMARK_SOURCES)),
    check('bookmarks_open_count_check', sql`${t.openCount} >= 0`),
    check('bookmarks_metadata_state_check', oneOf(t.metadataState, METADATA_STATES)),
  ],
);

// ---------- tags ----------

export const tags = sqliteTable(
  'tags',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    parentId: text('parent_id').references((): AnySQLiteColumn => tags.id, {
      onDelete: 'set null',
    }),
    name: text('name').notNull(),
    color: text('color'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Tag names are unique per user, case-insensitively.
    uniqueIndex('tags_user_name_unique').on(t.userId, sql`lower(${t.name})`),
    index('tags_parent_idx').on(t.parentId),
    check('tags_name_not_empty', sql`length(trim(${t.name})) > 0`),
  ],
);

export const bookmarkTags = sqliteTable(
  'bookmark_tags',
  {
    bookmarkId: text('bookmark_id')
      .notNull()
      .references(() => bookmarks.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
    origin: text('origin', { enum: TAG_ORIGINS }).notNull().default('user'),
    /** AI/rule tags start unconfirmed until the user accepts them. */
    confirmed: bool('confirmed').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.bookmarkId, t.tagId] }),
    index('bookmark_tags_tag_idx').on(t.tagId),
    check('bookmark_tags_origin_check', oneOf(t.origin, TAG_ORIGINS)),
  ],
);

// ---------- collections ----------

export const collections = sqliteTable(
  'collections',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    parentId: text('parent_id').references((): AnySQLiteColumn => collections.id, {
      onDelete: 'cascade',
    }),
    name: text('name').notNull(),
    icon: text('icon'),
    color: text('color'),
    sortOrder: integer('sort_order').notNull().default(0),
    isSmart: bool('is_smart').notNull().default(false),
    smartQuery: text('smart_query'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('collections_user_parent_idx').on(t.userId, t.parentId, t.sortOrder),
    check('collections_name_not_empty', sql`length(trim(${t.name})) > 0`),
    check(
      'collections_smart_query_check',
      sql`(${t.isSmart} = 0 and ${t.smartQuery} is null) or (${t.isSmart} = 1 and ${t.smartQuery} is not null)`,
    ),
  ],
);

export const bookmarkCollections = sqliteTable(
  'bookmark_collections',
  {
    bookmarkId: text('bookmark_id')
      .notNull()
      .references(() => bookmarks.id, { onDelete: 'cascade' }),
    collectionId: text('collection_id')
      .notNull()
      .references(() => collections.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.bookmarkId, t.collectionId] }),
    index('bookmark_collections_collection_idx').on(t.collectionId, t.sortOrder),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
export type SessionRow = typeof sessions.$inferSelect;
export type BookmarkRow = typeof bookmarks.$inferSelect;
export type NewBookmarkRow = typeof bookmarks.$inferInsert;
export type TagRow = typeof tags.$inferSelect;
export type CollectionRow = typeof collections.$inferSelect;
export type AssetRow = typeof assets.$inferSelect;
export type JobRow = typeof jobs.$inferSelect;
