import { z } from 'zod';

export const BOOKMARK_TYPES = ['link', 'note', 'image', 'file', 'pdf'] as const;
export const bookmarkTypeSchema = z.enum(BOOKMARK_TYPES);
export type BookmarkType = z.infer<typeof bookmarkTypeSchema>;

/** `catalog` = kept but rarely used (outside the cockpit); `trashed` = in the trash. */
export const BOOKMARK_STATUSES = ['active', 'catalog', 'trashed'] as const;
export const bookmarkStatusSchema = z.enum(BOOKMARK_STATUSES);
export type BookmarkStatus = z.infer<typeof bookmarkStatusSchema>;

export const READ_STATES = ['unread', 'reading', 'read'] as const;
export const readStateSchema = z.enum(READ_STATES);
export type ReadState = z.infer<typeof readStateSchema>;

export const BOOKMARK_SOURCES = ['web', 'extension', 'import', 'email', 'api', 'share'] as const;
export const bookmarkSourceSchema = z.enum(BOOKMARK_SOURCES);
export type BookmarkSource = z.infer<typeof bookmarkSourceSchema>;

/** Who attached a tag: the user, an AI suggestion or an automation rule. */
export const TAG_ORIGINS = ['user', 'ai', 'rule'] as const;
export const tagOriginSchema = z.enum(TAG_ORIGINS);
export type TagOrigin = z.infer<typeof tagOriginSchema>;
