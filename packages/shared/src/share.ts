import { z } from 'zod';
import { PASSWORD_MAX_LENGTH } from './auth.js';
import { dashboardColorSchema, groupSortModeSchema } from './dashboard.js';

/** What can be shared publicly (read only). */
export const SHARE_KINDS = ['collection', 'tab'] as const;
export const shareKindSchema = z.enum(SHARE_KINDS);
export type ShareKind = z.infer<typeof shareKindSchema>;

/** Only `view` for now; `edit` arrives with multi-user (phase 2). */
export const SHARE_PERMISSIONS = ['view'] as const;

export const SHARE_PASSWORD_MIN_LENGTH = 4;
export const SHARE_EXPIRY_MAX_DAYS = 3650;
/** How long an unlocked password-protected share stays open in the browser. */
export const SHARE_ACCESS_TTL_MS = 12 * 60 * 60 * 1000;
/** Upper bound of links shown on a public page (keeps responses small). */
export const SHARE_MAX_LINKS = 5000;

const sharePasswordSchema = z.string().min(SHARE_PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);
const expiresInDaysSchema = z.number().int().min(1).max(SHARE_EXPIRY_MAX_DAYS);

/** A share as its owner sees it. */
export const shareSchema = z
  .object({
    id: z.string(),
    kind: shareKindSchema,
    targetId: z.string(),
    /** Collection path or tab name. */
    targetName: z.string(),
    /** Secret part of the public link `/s/{token}`. */
    token: z.string(),
    hasPassword: z.boolean(),
    includeSubcollections: z.boolean(),
    includeNotesAndTags: z.boolean(),
    expiresAt: z.iso.datetime().nullable(),
    viewCount: z.number().int().nonnegative(),
    lastViewedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Share' });
export type Share = z.infer<typeof shareSchema>;

export const shareListQuerySchema = z.object({
  kind: shareKindSchema.optional(),
  targetId: z.string().max(64).optional(),
});

export const shareListResponseSchema = z
  .object({ items: z.array(shareSchema) })
  .meta({ id: 'ShareList' });
export type ShareListResponse = z.infer<typeof shareListResponseSchema>;

export const createShareRequestSchema = z
  .object({
    kind: shareKindSchema,
    targetId: z.string().min(1).max(64),
    password: sharePasswordSchema.optional(),
    /** Days until the link stops working; omitted or null = never. */
    expiresInDays: expiresInDaysSchema.nullable().optional(),
    /** Collections only: also show the links of sub-collections. */
    includeSubcollections: z.boolean().default(true),
    /** Notes and tags are often private, so they are hidden unless enabled. */
    includeNotesAndTags: z.boolean().default(false),
  })
  .meta({ id: 'CreateShareRequest' });
export type CreateShareRequest = z.input<typeof createShareRequestSchema>;

export const updateShareRequestSchema = z
  .object({
    /** New password; null removes the password. */
    password: sharePasswordSchema.nullable(),
    /** Days from now; null = never expires. */
    expiresInDays: expiresInDaysSchema.nullable(),
    includeSubcollections: z.boolean(),
    includeNotesAndTags: z.boolean(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { error: 'At least one field is required' })
  .meta({ id: 'UpdateShareRequest' });
export type UpdateShareRequest = z.infer<typeof updateShareRequestSchema>;

// ---------- public (visitors) ----------

export const publicLinkSchema = z
  .object({
    title: z.string(),
    url: z.string(),
    description: z.string(),
    /** Share-scoped favicon URL, or null. */
    faviconUrl: z.string().nullable(),
    /** Only when the owner enabled notes and tags. */
    note: z.string().optional(),
    tags: z.array(z.string()).optional(),
  })
  .meta({ id: 'PublicLink' });
export type PublicLink = z.infer<typeof publicLinkSchema>;

const publicShareCommon = {
  expiresAt: z.iso.datetime().nullable(),
  /** True when the list was cut at SHARE_MAX_LINKS. */
  truncated: z.boolean(),
};

export const publicShareSchema = z
  .discriminatedUnion('kind', [
    z.object({
      ...publicShareCommon,
      kind: z.literal('collection'),
      title: z.string(),
      /** The collection itself first (path ''), then sub-collections by path relative to it. */
      sections: z.array(z.object({ path: z.string(), links: z.array(publicLinkSchema) })),
    }),
    z.object({
      ...publicShareCommon,
      kind: z.literal('tab'),
      title: z.string(),
      columns: z.number().int().min(1),
      groups: z.array(
        z.object({
          name: z.string(),
          color: dashboardColorSchema.nullable(),
          column: z.number().int().min(1),
          sortMode: groupSortModeSchema,
          links: z.array(publicLinkSchema),
        }),
      ),
    }),
  ])
  .meta({ id: 'PublicShare' });
export type PublicShare = z.infer<typeof publicShareSchema>;

export const unlockShareRequestSchema = z
  .object({ password: z.string().min(1).max(PASSWORD_MAX_LENGTH) })
  .meta({ id: 'UnlockShareRequest' });

export const unlockShareResponseSchema = z
  .object({
    /** Send as `?access=` (page and favicons) until it expires. */
    access: z.string(),
    expiresAt: z.iso.datetime(),
  })
  .meta({ id: 'UnlockShareResponse' });
export type UnlockShareResponse = z.infer<typeof unlockShareResponseSchema>;
