import { z } from 'zod';
import { localeSchema } from './locale.js';

export const PASSWORD_MIN_LENGTH = 9;
/** Upper bound protects the server from hashing huge inputs. */
export const PASSWORD_MAX_LENGTH = 256;

export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const passwordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);

export const USER_ROLES = ['admin', 'user'] as const;
export const userRoleSchema = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof userRoleSchema>;

export const registerRequestSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    locale: localeSchema.optional(),
    /** Token of an invite link: registers also while registration is closed (ADR 0042). */
    invite: z.string().min(1).max(200).optional(),
  })
  .meta({ id: 'RegisterRequest' });
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const loginRequestSchema = z
  .object({
    email: emailSchema,
    // No min length on login: policy changes must not lock out existing users.
    password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  })
  .meta({ id: 'LoginRequest' });
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const userSchema = z
  .object({
    id: z.string().min(1),
    email: z.email(),
    role: userRoleSchema,
    locale: localeSchema,
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'User' });
export type User = z.infer<typeof userSchema>;

export const authResponseSchema = z.object({ user: userSchema }).meta({ id: 'AuthResponse' });
export type AuthResponse = z.infer<typeof authResponseSchema>;

/** Current session state: `user` is `null` when signed out (always HTTP 200). */
export const sessionResponseSchema = z
  .object({ user: userSchema.nullable() })
  .meta({ id: 'SessionResponse' });
export type SessionResponse = z.infer<typeof sessionResponseSchema>;

/** Public information the login/registration screens need before anyone is signed in. */
export const authStatusSchema = z
  .object({
    /** No user exists yet: the next registration creates the administrator. */
    setupRequired: z.boolean(),
    registrationOpen: z.boolean(),
    /** E-mail is set up: "Forgot password?" works (ADR 0065). */
    mailEnabled: z.boolean().default(false),
    /** Single sign-on (ADR 0080): the button text, or null when it is off. */
    ssoLabel: z.union([z.string(), z.null()]).default(null),
    /** Password sign-in only for administrators. */
    ssoOnly: z.boolean().default(false),
    /** Public links and RSS feeds allowed on this instance (ADR 0082). */
    publicLinks: z.boolean().default(true),
    publicFeeds: z.boolean().default(true),
  })
  .meta({ id: 'AuthStatus' });
export type AuthStatus = z.infer<typeof authStatusSchema>;

/** Name of the session cookie (with the `__Host-` prefix when served over HTTPS). */
export const SESSION_COOKIE = 'hort_session';
export const SESSION_COOKIE_SECURE = `__Host-${SESSION_COOKIE}`;
