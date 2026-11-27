import { z } from 'zod';
import { passwordSchema, userRoleSchema } from './auth.js';

/** A user as administrators see it (ADR 0042). */
export const adminUserSchema = z
  .object({
    id: z.string(),
    email: z.string(),
    role: userRoleSchema,
    createdAt: z.iso.datetime(),
    /** Bookmarks outside the trash. */
    bookmarks: z.number().int().min(0),
    twoFactor: z.boolean(),
    /** Last activity of any session; null when never signed in since sessions were tracked. */
    lastSeenAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'AdminUser' });
export type AdminUser = z.infer<typeof adminUserSchema>;

export const adminUserListSchema = z
  .object({ items: z.array(adminUserSchema) })
  .meta({ id: 'AdminUserList' });

export const updateAdminUserRequestSchema = z
  .object({ role: userRoleSchema })
  .meta({ id: 'UpdateAdminUserRequest' });

export const registrationSettingsSchema = z
  .object({
    /** Anyone who knows the address may register; invite links work either way. */
    open: z.boolean(),
  })
  .meta({ id: 'RegistrationSettings' });
export type RegistrationSettings = z.infer<typeof registrationSettingsSchema>;

export const INVITE_DAYS_MAX = 30;

export const inviteSchema = z
  .object({
    id: z.string(),
    role: userRoleSchema,
    expiresAt: z.iso.datetime(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Invite' });
export type Invite = z.infer<typeof inviteSchema>;

export const inviteListSchema = z
  .object({ items: z.array(inviteSchema) })
  .meta({ id: 'InviteList' });

export const createInviteRequestSchema = z
  .object({
    role: userRoleSchema.default('user'),
    expiresInDays: z.number().int().min(1).max(INVITE_DAYS_MAX).default(7),
  })
  .meta({ id: 'CreateInviteRequest' });
export type CreateInviteRequest = z.input<typeof createInviteRequestSchema>;

/** The link is shown once: only a hash of its token is stored. */
export const createdLinkSchema = z
  .object({
    /** Path on this instance, e.g. `/register?invite=…` or `/reset-password?token=…`. */
    path: z.string(),
    expiresAt: z.iso.datetime(),
  })
  .meta({ id: 'CreatedLink' });
export type CreatedLink = z.infer<typeof createdLinkSchema>;

export const inviteCheckSchema = z.object({ valid: z.boolean() }).meta({ id: 'InviteCheck' });

export const resetCheckSchema = z
  .object({ valid: z.boolean(), email: z.string().nullable() })
  .meta({ id: 'ResetCheck' });

export const resetPasswordRequestSchema = z
  .object({ token: z.string().min(1).max(200), password: passwordSchema })
  .meta({ id: 'ResetPasswordRequest' });
export type ResetPasswordRequest = z.infer<typeof resetPasswordRequestSchema>;
