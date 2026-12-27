import {
  HIGHLIGHT_COLORS,
  ARCHIVE_REASONS,
  ARCHIVE_STATES,
  SNAPSHOT_KINDS,
  AUDIT_ACTIONS,
  LINK_CHECK_STATES,
  BOOKMARK_SOURCES,
  BOOKMARK_STATUSES,
  BOOKMARK_TYPES,
  DASHBOARD_COLORS,
  DASHBOARD_MAX_COLUMNS,
  GROUP_SORT_MODES,
  DEFAULT_LOCALE,
  METADATA_STATES,
  READ_STATES,
  SUPPORTED_LOCALES,
  TAG_ORIGINS,
  USAGE_SUGGESTION_KINDS,
  TOKEN_SCOPES,
  SHARE_KINDS,
  SHARE_PERMISSIONS,
  USER_ROLES,
  SYNC_ENTITIES,
} from '@hort/shared';
import { sql, type SQL } from 'drizzle-orm';
import {
  blob,
  check,
  index,
  integer,
  primaryKey,
  real,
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
    /** Base32 TOTP secret; set during setup, active once `totpEnabledAt` is set (ADR 0038). */
    totpSecret: text('totp_secret'),
    totpEnabledAt: timestamp('totp_enabled_at'),
    /** Last accepted time step, so a code cannot be used twice. */
    totpLastStep: integer('totp_last_step'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('users_email_unique').on(t.email),
    check('users_role_check', oneOf(t.role, USER_ROLES)),
    check('users_locale_check', oneOf(t.locale, SUPPORTED_LOCALES)),
  ],
);

/** Invite links (new accounts) and password reset links made by administrators (ADR 0042). */
export const invites = sqliteTable(
  'invites',
  {
    id: id(),
    /** SHA-256 of the token; the token itself is only in the link. */
    tokenHash: text('token_hash').notNull(),
    kind: text('kind', { enum: ['invite', 'reset'] }).notNull(),
    /** Role of the account an invite creates. */
    role: text('role', { enum: USER_ROLES }).notNull().default('user'),
    /** The account a reset link is for. */
    userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('invites_token_unique').on(t.tokenHash),
    check('invites_kind_check', sql`${t.kind} in ('invite', 'reset')`),
    check('invites_role_check', oneOf(t.role, USER_ROLES)),
  ],
);

/** Single sign-on identities linked to an account (ADR 0080): issuer + subject, never reused. */
export const userIdentities = sqliteTable(
  'user_identities',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    issuer: text('issuer').notNull(),
    subject: text('subject').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.issuer, t.subject] }),
    index('user_identities_user_idx').on(t.userId),
  ],
);

/** One-time recovery codes for 2FA, stored as SHA-256 hashes (ADR 0038). */
export const recoveryCodes = sqliteTable(
  'recovery_codes',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    usedAt: timestamp('used_at'),
    createdAt: createdAt(),
  },
  (t) => [index('recovery_codes_user_idx').on(t.userId)],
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

/** API tokens for the extension and scripts; only a SHA-256 hash of the token is stored. */
export const apiTokens = sqliteTable(
  'api_tokens',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    tokenHash: text('token_hash').notNull(),
    /** First characters of the token, shown in the UI to tell tokens apart. */
    prefix: text('prefix').notNull(),
    scope: text('scope', { enum: TOKEN_SCOPES }).notNull(),
    createdAt: createdAt(),
    lastUsedAt: timestamp('last_used_at'),
    expiresAt: timestamp('expires_at'),
  },
  (t) => [
    uniqueIndex('api_tokens_hash_unique').on(t.tokenHash),
    index('api_tokens_user_idx').on(t.userId),
    check('api_tokens_scope_check', oneOf(t.scope, TOKEN_SCOPES)),
  ],
);

// ---------- instance ----------

/** Instance-wide settings managed by admins (key → JSON value). */
export const instanceSettings = sqliteTable('instance_settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  updatedAt: updatedAt(),
});

/**
 * A person's own automatic backup to a WebDAV folder (ADR 0093): their JSON export, daily or
 * weekly. The password is stored like the instance backup's secrets and never returned.
 */
export const userBackups = sqliteTable('user_backups', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  enabled: bool('enabled').notNull().default(false),
  url: text('url').notNull().default(''),
  username: text('username').notNull().default(''),
  password: text('password').notNull().default(''),
  frequency: text('frequency', { enum: ['daily', 'weekly'] })
    .notNull()
    .default('daily'),
  keep: integer('keep').notNull().default(7),
  lastRunAt: timestamp('last_run_at'),
  lastOk: bool('last_ok'),
  lastFile: text('last_file'),
  lastError: text('last_error'),
  /** Why the last run failed, for a translated message (`UserBackupFailureReason`). */
  lastReason: text('last_reason'),
  lastStatus: integer('last_status'),
  updatedAt: updatedAt(),
});

/**
 * Subscribed RSS/Atom feeds (ADR 0094): new entries become bookmarks, checked about hourly.
 * Bookmarks keep the source `import`; `feedSubscriptionItems` remembers what was seen.
 */
export const feedSubscriptions = sqliteTable(
  'feed_subscriptions',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    title: text('title').notNull().default(''),
    /** Where new entries go; null: only the library. */
    collectionId: text('collection_id').references(() => collections.id, {
      onDelete: 'set null',
    }),
    /** Tags every new entry gets (JSON array of names). */
    tags: text('tags', { mode: 'json' })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    enabled: bool('enabled').notNull().default(true),
    etag: text('etag'),
    lastModified: text('last_modified'),
    lastCheckedAt: timestamp('last_checked_at'),
    lastOk: bool('last_ok'),
    lastError: text('last_error'),
    /** Entries saved from this feed so far. */
    savedCount: integer('saved_count').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index('feed_subscriptions_user_idx').on(t.userId),
    uniqueIndex('feed_subscriptions_user_url_unique').on(t.userId, t.url),
  ],
);

/** Entries of a subscribed feed already seen (saved or skipped), so they are not added again. */
export const feedSubscriptionItems = sqliteTable(
  'feed_subscription_items',
  {
    subscriptionId: text('subscription_id')
      .notNull()
      .references(() => feedSubscriptions.id, { onDelete: 'cascade' }),
    /** The entry's guid/id, or its link when it has none. */
    itemKey: text('item_key').notNull(),
    seenAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.subscriptionId, t.itemKey] })],
);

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
    /** Resurface the bookmark on this date (reminder, ADR 0051); null = none. */
    remindAt: timestamp('remind_at'),
    /** Uploaded file (ADR 0060): SHA-256 in DATA_DIR/uploads, original name, type, size. */
    fileId: text('file_id'),
    fileName: text('file_name'),
    fileMime: text('file_mime'),
    fileSize: integer('file_size'),
    /** Text of an uploaded PDF, for full-text and semantic search (ADR 0067). */
    fileText: text('file_text'),
    /** Main color of an uploaded image (ADR 0072): hex and its color name for `color:`. */
    fileColor: text('file_color'),
    fileColorBucket: text('file_color_bucket'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('bookmarks_user_status_created_idx').on(t.userId, t.status, t.createdAt),
    index('bookmarks_user_normalized_url_idx').on(t.userId, t.normalizedUrl),
    index('bookmarks_user_remind_idx').on(t.userId, t.remindAt),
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

/** People a collection is shared with, and their role (ADR 0043). */
export const collectionMembers = sqliteTable(
  'collection_members',
  {
    collectionId: text('collection_id')
      .notNull()
      .references(() => collections.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['viewer', 'editor', 'admin'] })
      .notNull()
      .default('viewer'),
    addedBy: text('added_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.collectionId, t.userId] }),
    index('collection_members_user_idx').on(t.userId),
    check('collection_members_role_check', sql`${t.role} in ('viewer', 'editor', 'admin')`),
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

// ---------- cockpit (dashboard) ----------

const color = (name: string) => text(name, { enum: DASHBOARD_COLORS });
const colorCheck = (name: string, column: AnySQLiteColumn) =>
  check(name, sql`${column} is null or ${oneOf(column, DASHBOARD_COLORS)}`);

export const dashboardTabs = sqliteTable(
  'dashboard_tabs',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: color('color'),
    columns: integer('columns').notNull().default(3),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('dashboard_tabs_user_idx').on(t.userId, t.sortOrder),
    colorCheck('dashboard_tabs_color_check', t.color),
    check(
      'dashboard_tabs_columns_check',
      sql`${t.columns} between 1 and ${sql.raw(String(DASHBOARD_MAX_COLUMNS))}`,
    ),
    check('dashboard_tabs_name_not_empty', sql`length(trim(${t.name})) > 0`),
  ],
);

export const dashboardGroups = sqliteTable(
  'dashboard_groups',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tabId: text('tab_id')
      .notNull()
      .references(() => dashboardTabs.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: color('color'),
    /** 1-based column within the tab. */
    column: integer('column').notNull().default(1),
    sortOrder: integer('sort_order').notNull().default(0),
    sortMode: text('sort_mode', { enum: GROUP_SORT_MODES }).notNull().default('manual'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('dashboard_groups_tab_idx').on(t.tabId, t.column, t.sortOrder),
    colorCheck('dashboard_groups_color_check', t.color),
    check('dashboard_groups_sort_mode_check', oneOf(t.sortMode, GROUP_SORT_MODES)),
    check(
      'dashboard_groups_column_check',
      sql`${t.column} between 1 and ${sql.raw(String(DASHBOARD_MAX_COLUMNS))}`,
    ),
    check('dashboard_groups_name_not_empty', sql`length(trim(${t.name})) > 0`),
  ],
);

/** A bookmark placed in a cockpit group – a reference, never a copy. */
export const dashboardItems = sqliteTable(
  'dashboard_items',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    groupId: text('group_id')
      .notNull()
      .references(() => dashboardGroups.id, { onDelete: 'cascade' }),
    bookmarkId: text('bookmark_id')
      .notNull()
      .references(() => bookmarks.id, { onDelete: 'cascade' }),
    color: color('color'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('dashboard_items_group_bookmark_unique').on(t.groupId, t.bookmarkId),
    index('dashboard_items_group_idx').on(t.groupId, t.sortOrder),
    index('dashboard_items_bookmark_idx').on(t.bookmarkId),
    colorCheck('dashboard_items_color_check', t.color),
  ],
);

// ---------- public shares ----------

/**
 * Public read-only links to a collection or a cockpit tab (ADR 0025). Exactly one target is set,
 * matching `kind`; deleting the target deletes the share.
 */
export const shares = sqliteTable(
  'shares',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: SHARE_KINDS }).notNull(),
    collectionId: text('collection_id').references(() => collections.id, { onDelete: 'cascade' }),
    tabId: text('tab_id').references(() => dashboardTabs.id, { onDelete: 'cascade' }),
    /** Secret part of the link; kept readable so the owner can copy the link again. */
    token: text('token').notNull(),
    permission: text('permission', { enum: SHARE_PERMISSIONS }).notNull().default('view'),
    passwordHash: text('password_hash'),
    includeSubcollections: bool('include_subcollections').notNull().default(true),
    includeNotesAndTags: bool('include_notes_and_tags').notNull().default(false),
    expiresAt: timestamp('expires_at'),
    viewCount: integer('view_count').notNull().default(0),
    lastViewedAt: timestamp('last_viewed_at'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('shares_token_unique').on(t.token),
    index('shares_user_idx').on(t.userId),
    index('shares_collection_idx').on(t.collectionId),
    index('shares_tab_idx').on(t.tabId),
    check('shares_kind_check', oneOf(t.kind, SHARE_KINDS)),
    check('shares_permission_check', oneOf(t.permission, SHARE_PERMISSIONS)),
    check(
      'shares_target_check',
      sql`(${t.kind} = 'collection' and ${t.collectionId} is not null and ${t.tabId} is null) or (${t.kind} = 'tab' and ${t.tabId} is not null and ${t.collectionId} is null)`,
    ),
  ],
);

// ---------- archive ----------

/** Archive state per bookmark (ADR 0032); one row once the bookmark was queued. */
export const archives = sqliteTable(
  'archives',
  {
    bookmarkId: text('bookmark_id')
      .primaryKey()
      .references(() => bookmarks.id, { onDelete: 'cascade' }),
    state: text('state', { enum: ARCHIVE_STATES }).notNull(),
    reason: text('reason', { enum: ARCHIVE_REASONS }),
    httpStatus: integer('http_status'),
    /** Address after redirects when captured. */
    finalUrl: text('final_url'),
    /** Title found by the reader view. */
    title: text('title'),
    size: integer('size').notNull().default(0),
    archivedAt: timestamp('archived_at'),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('archives_state_idx').on(t.state),
    check('archives_state_check', oneOf(t.state, ARCHIVE_STATES)),
    check('archives_reason_check', sql`${t.reason} is null or ${oneOf(t.reason, ARCHIVE_REASONS)}`),
    check('archives_size_check', sql`${t.size} >= 0`),
  ],
);

/**
 * Files of the latest archive of a bookmark. Files live in DATA_DIR/archive, named by content
 * hash (shared between identical snapshots); unreferenced files are removed by the cleanup.
 */
export const snapshots = sqliteTable(
  'snapshots',
  {
    id: id(),
    bookmarkId: text('bookmark_id')
      .notNull()
      .references(() => bookmarks.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: SNAPSHOT_KINDS }).notNull(),
    /** Path relative to DATA_DIR/archive. */
    file: text('file').notNull(),
    mimeType: text('mime_type').notNull(),
    size: integer('size').notNull(),
    contentHash: text('content_hash').notNull(),
    /** Plain text of the reader view (for full-text search). */
    text: text('text'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('snapshots_bookmark_kind_unique').on(t.bookmarkId, t.kind),
    index('snapshots_file_idx').on(t.file),
    check('snapshots_kind_check', oneOf(t.kind, SNAPSHOT_KINDS)),
    check('snapshots_size_check', sql`${t.size} >= 0`),
  ],
);

// ---------- highlights ----------

/** Highlights in the reader view, anchored to the article text (ADR 0035). */
export const highlights = sqliteTable(
  'highlights',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    bookmarkId: text('bookmark_id')
      .notNull()
      .references(() => bookmarks.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    prefix: text('prefix').notNull().default(''),
    suffix: text('suffix').notNull().default(''),
    position: integer('position').notNull().default(0),
    color: text('color', { enum: HIGHLIGHT_COLORS }).notNull().default('yellow'),
    /** Markdown. */
    note: text('note').notNull().default(''),
    /** Spaced repetition (ADR 0058): next review; null = never reviewed (due now). */
    reviewDueAt: timestamp('review_due_at'),
    reviewIntervalDays: integer('review_interval_days').notNull().default(0),
    /** Ease in percent (250 = 2.5×). */
    reviewEase: integer('review_ease').notNull().default(250),
    reviewReps: integer('review_reps').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('highlights_bookmark_idx').on(t.bookmarkId, t.position),
    index('highlights_review_idx').on(t.userId, t.reviewDueAt),
    index('highlights_user_idx').on(t.userId, t.id),
    check('highlights_color_check', oneOf(t.color, HIGHLIGHT_COLORS)),
    check('highlights_text_not_empty', sql`length(${t.text}) > 0`),
  ],
);

// ---------- reading progress ----------

/** Scroll position in the reader view per bookmark (ADR 0033). */
export const readingProgress = sqliteTable(
  'reading_progress',
  {
    bookmarkId: text('bookmark_id')
      .primaryKey()
      .references(() => bookmarks.id, { onDelete: 'cascade' }),
    progress: real('progress').notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [check('reading_progress_range', sql`${t.progress} >= 0 and ${t.progress} <= 1`)],
);

// ---------- link checks ----------

/** Latest dead link check per bookmark (ADR 0029); reset when the URL changes. */
export const linkChecks = sqliteTable(
  'link_checks',
  {
    bookmarkId: text('bookmark_id')
      .primaryKey()
      .references(() => bookmarks.id, { onDelete: 'cascade' }),
    state: text('state', { enum: LINK_CHECK_STATES }).notNull(),
    httpStatus: integer('http_status'),
    finalUrl: text('final_url'),
    /** Transient failures in a row (timeouts, server errors). */
    failures: integer('failures').notNull().default(0),
    checkedAt: timestamp('checked_at').notNull(),
    nextCheckAt: timestamp('next_check_at').notNull(),
    /** Wayback Machine copy found for a broken link (ADR 0061); null if none or not looked up. */
    waybackUrl: text('wayback_url'),
    /** When the Wayback Machine was asked (once per broken period). */
    waybackCheckedAt: timestamp('wayback_checked_at'),
  },
  (t) => [
    index('link_checks_next_idx').on(t.nextCheckAt),
    index('link_checks_state_idx').on(t.state),
    check('link_checks_state_check', oneOf(t.state, LINK_CHECK_STATES)),
    check('link_checks_failures_check', sql`${t.failures} >= 0`),
  ],
);

// ---------- audit log ----------

/**
 * Bulk operations with the state of the affected bookmarks before the change, so they can be
 * undone (ADR 0027). Entries are deleted after `UNDO_RETENTION_DAYS`.
 */
// ---------- webhooks ----------

/** Outgoing webhooks of a user (ADR 0041). */
export const webhooks = sqliteTable(
  'webhooks',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    url: text('url').notNull(),
    /** HMAC-SHA256 signing key; readable because every delivery is signed with it. */
    secret: text('secret').notNull(),
    events: text('events', { mode: 'json' }).$type<string[]>().notNull(),
    enabled: bool('enabled').notNull().default(true),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    disabledReason: text('disabled_reason', { enum: ['failures'] }),
    lastDeliveryAt: timestamp('last_delivery_at'),
    lastStatus: text('last_status', { enum: ['ok', 'failed'] }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('webhooks_user_idx').on(t.userId)],
);

/** Recent deliveries per webhook (pruned to the newest ones), for debugging integrations. */
export const webhookDeliveries = sqliteTable(
  'webhook_deliveries',
  {
    id: id(),
    webhookId: text('webhook_id')
      .notNull()
      .references(() => webhooks.id, { onDelete: 'cascade' }),
    event: text('event').notNull(),
    /** The JSON body that is sent (fixed at the time of the event). */
    payload: text('payload').notNull(),
    status: text('status', { enum: ['pending', 'ok', 'failed'] })
      .notNull()
      .default('pending'),
    httpStatus: integer('http_status'),
    error: text('error'),
    attempts: integer('attempts').notNull().default(0),
    durationMs: integer('duration_ms'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('webhook_deliveries_webhook_idx').on(t.webhookId, t.createdAt)],
);

// ---------- embeddings ----------

/**
 * Embedding of a bookmark for semantic search (ADR 0047): L2-normalized float32 vector of the
 * model in `model`; `textHash` detects changed input.
 */
export const embeddings = sqliteTable(
  'embeddings',
  {
    bookmarkId: text('bookmark_id')
      .primaryKey()
      .references(() => bookmarks.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    model: text('model').notNull(),
    dimensions: integer('dimensions').notNull(),
    vector: blob('vector', { mode: 'buffer' }).notNull(),
    textHash: text('text_hash').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
  },
  (t) => [
    index('embeddings_user_idx').on(t.userId, t.model),
    check('embeddings_dimensions_check', sql`${t.dimensions} > 0`),
  ],
);

/**
 * Change detection of a bookmark's page (ADR 0055): the main text as paragraphs (JSON array) of
 * the last two versions. A row means "watched".
 */
export const pageWatches = sqliteTable(
  'page_watches',
  {
    bookmarkId: text('bookmark_id')
      .primaryKey()
      .references(() => bookmarks.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    textHash: text('text_hash'),
    paragraphs: text('paragraphs', { mode: 'json' }).$type<string[]>(),
    previousParagraphs: text('previous_paragraphs', { mode: 'json' }).$type<string[]>(),
    checkedAt: timestamp('checked_at'),
    changedAt: timestamp('changed_at'),
    seenAt: timestamp('seen_at'),
    lastError: text('last_error'),
    /** When the next check is due. */
    dueAt: timestamp('due_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('page_watches_due_idx').on(t.dueAt), index('page_watches_user_idx').on(t.userId)],
);

/** Private RSS feed of a collection or smart list (ADR 0057); the token is the secret URL. */
export const feeds = sqliteTable(
  'feeds',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    collectionId: text('collection_id')
      .notNull()
      .references(() => collections.id, { onDelete: 'cascade' }),
    token: text('token').notNull(),
    lastFetchedAt: timestamp('last_fetched_at'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('feeds_token_unique').on(t.token),
    uniqueIndex('feeds_collection_unique').on(t.collectionId),
  ],
);

/** AI summary of a bookmark's archived page (ADR 0063), made on request. */
export const summaries = sqliteTable('summaries', {
  bookmarkId: text('bookmark_id')
    .primaryKey()
    .references(() => bookmarks.id, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  model: text('model').notNull(),
  createdAt: createdAt(),
});

/** Secret part of a person's "save by e-mail" address (ADR 0066), e.g. hort+<token>@… */
export const inboxTokens = sqliteTable(
  'inbox_tokens',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    token: text('token').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('inbox_tokens_token_unique').on(t.token)],
);

/**
 * Floccus sync (ADR 0069): stable XBEL ids for collections ("folder") and for a bookmark in a
 * collection or at the top ("placement"), so moves, renames and deletions can be told apart.
 */
export const floccusIds = sqliteTable(
  'floccus_ids',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    num: integer('num').notNull(),
    kind: text('kind', { enum: ['folder', 'placement'] }).notNull(),
    collectionId: text('collection_id'),
    bookmarkId: text('bookmark_id'),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.num] }),
    index('floccus_ids_ref_idx').on(t.userId, t.kind, t.collectionId, t.bookmarkId),
  ],
);

/** Small helper files Floccus keeps next to the bookmarks file (its lock file). */
export const floccusFiles = sqliteTable(
  'floccus_files',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    content: text('content').notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.name] })],
);

/** Usage suggestions (ADR 0050) the person declined: not suggested again for this bookmark. */
export const usageDismissals = sqliteTable(
  'usage_dismissals',
  {
    bookmarkId: text('bookmark_id')
      .notNull()
      .references(() => bookmarks.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: USAGE_SUGGESTION_KINDS }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.bookmarkId, t.kind] }),
    check('usage_dismissals_kind_check', oneOf(t.kind, USAGE_SUGGESTION_KINDS)),
  ],
);

export const TAG_SUGGESTION_STATES = ['open', 'rejected'] as const;

/**
 * Tags the AI suggested for a bookmark (ADR 0048). Kept apart from `bookmark_tags` so suggestions
 * never show up in tag lists, filters, counts or shares before the user accepts them. A rejected
 * suggestion is remembered so it is not suggested again.
 */
export const tagSuggestions = sqliteTable(
  'tag_suggestions',
  {
    bookmarkId: text('bookmark_id')
      .notNull()
      .references(() => bookmarks.id, { onDelete: 'cascade' }),
    /** tagKey(name): case-insensitive identity. */
    key: text('key').notNull(),
    name: text('name').notNull(),
    state: text('state', { enum: TAG_SUGGESTION_STATES }).notNull().default('open'),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.bookmarkId, t.key] }),
    check('tag_suggestions_state_check', oneOf(t.state, TAG_SUGGESTION_STATES)),
    check('tag_suggestions_name_not_empty', sql`length(trim(${t.name})) > 0`),
  ],
);

// ---------- rules ----------

/** Automation rules of a user (ADR 0045): a saved search plus actions. */
export const rules = sqliteTable(
  'rules',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Condition in the search language. */
    query: text('query').notNull(),
    onSave: bool('on_save').notNull().default(true),
    onSchedule: bool('on_schedule').notNull().default(false),
    enabled: bool('enabled').notNull().default(true),
    /** JSON array of `RuleAction`. */
    actions: text('actions', { mode: 'json' }).$type<unknown[]>().notNull(),
    lastRunAt: timestamp('last_run_at'),
    lastAffected: integer('last_affected').notNull().default(0),
    /** Last daily run, so the schedule runs once a day. */
    lastScheduledAt: timestamp('last_scheduled_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('rules_user_idx').on(t.userId),
    check('rules_name_not_empty', sql`length(trim(${t.name})) > 0`),
    check('rules_last_affected_check', sql`${t.lastAffected} >= 0`),
  ],
);

export const auditLog = sqliteTable(
  'audit_log',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    action: text('action', { enum: AUDIT_ACTIONS }).notNull(),
    /** The request's action parameters (JSON). */
    params: text('params').notNull().default('{}'),
    /** State of the affected bookmarks before the operation (JSON, see `auditSnapshotSchema`). */
    snapshot: text('snapshot').notNull(),
    affected: integer('affected').notNull().default(0),
    undoneAt: timestamp('undone_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('audit_log_user_created_idx').on(t.userId, t.createdAt),
    check('audit_log_action_check', oneOf(t.action, AUDIT_ACTIONS)),
  ],
);

// ---------- sync (ADR 0086) ----------

/**
 * Change feed: one row per changed bookmark, tag, collection or cockpit part, holding only its
 * newest change (a new change replaces the row and gets a new `seq`). Written by the triggers of
 * migration 0036, so every way of changing data is covered; deletions keep their row as a
 * tombstone until it is older than SYNC_RETENTION_DAYS.
 */
export const changeLog = sqliteTable(
  'change_log',
  {
    seq: integer('seq').primaryKey({ autoIncrement: true }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    entity: text('entity', { enum: SYNC_ENTITIES }).notNull(),
    entityId: text('entity_id').notNull(),
    changedAt: timestamp('changed_at').notNull(),
  },
  (t) => [
    uniqueIndex('change_log_entity_unique').on(t.entity, t.entityId),
    index('change_log_user_seq_idx').on(t.userId, t.seq),
    index('change_log_changed_idx').on(t.changedAt),
    check('change_log_entity_check', oneOf(t.entity, SYNC_ENTITIES)),
  ],
);

/**
 * Answers to requests sent with an `Idempotency-Key` (ADR 0086), so a client that repeats a
 * request after a lost connection gets the first answer instead of a second change. Kept for a
 * day; `status` 0 marks a request that is still running.
 */
export const idempotencyKeys = sqliteTable(
  'idempotency_keys',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    method: text('method').notNull(),
    path: text('path').notNull(),
    status: integer('status').notNull().default(0),
    body: text('body'),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.key] }),
    index('idempotency_keys_created_idx').on(t.createdAt),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
export type SessionRow = typeof sessions.$inferSelect;
export type ApiTokenRow = typeof apiTokens.$inferSelect;
export type ShareRow = typeof shares.$inferSelect;
export type AuditLogRow = typeof auditLog.$inferSelect;
export type LinkCheckRow = typeof linkChecks.$inferSelect;
export type ArchiveRow = typeof archives.$inferSelect;
export type HighlightRow = typeof highlights.$inferSelect;
export type SnapshotRow = typeof snapshots.$inferSelect;
export type BookmarkRow = typeof bookmarks.$inferSelect;
export type NewBookmarkRow = typeof bookmarks.$inferInsert;
export type TagRow = typeof tags.$inferSelect;
export type CollectionRow = typeof collections.$inferSelect;
export type AssetRow = typeof assets.$inferSelect;
export type JobRow = typeof jobs.$inferSelect;
export type WebhookRow = typeof webhooks.$inferSelect;
export type RuleRow = typeof rules.$inferSelect;
export type EmbeddingRow = typeof embeddings.$inferSelect;
export type TagSuggestionRow = typeof tagSuggestions.$inferSelect;
export type PageWatchRow = typeof pageWatches.$inferSelect;
export type WebhookDeliveryRow = typeof webhookDeliveries.$inferSelect;
