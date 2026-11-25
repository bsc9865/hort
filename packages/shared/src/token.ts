import { z } from 'zod';

/**
 * API token scopes. `write` includes `read`. Account and token management always need a real
 * sign-in (session), whatever the scope.
 */
export const TOKEN_SCOPES = ['read', 'write'] as const;
export const tokenScopeSchema = z.enum(TOKEN_SCOPES);
export type TokenScope = z.infer<typeof tokenScopeSchema>;

/** Prefix of every API token; helps secret scanners and users recognize them. */
export const API_TOKEN_PREFIX = 'hort_';
export const TOKEN_NAME_MAX_LENGTH = 100;

export const apiTokenSchema = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    scope: tokenScopeSchema,
    /** First characters of the token, to tell tokens apart; the full token is shown only once. */
    prefix: z.string(),
    createdAt: z.iso.datetime(),
    lastUsedAt: z.iso.datetime().nullable(),
    expiresAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'ApiToken' });
export type ApiToken = z.infer<typeof apiTokenSchema>;

export const apiTokenListResponseSchema = z
  .object({ items: z.array(apiTokenSchema) })
  .meta({ id: 'ApiTokenListResponse' });
export type ApiTokenListResponse = z.infer<typeof apiTokenListResponseSchema>;

export const createApiTokenRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(TOKEN_NAME_MAX_LENGTH),
    scope: tokenScopeSchema.default('write'),
    /** Days until the token expires; omitted or null = never. */
    expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
  })
  .meta({ id: 'CreateApiTokenRequest' });
export type CreateApiTokenRequest = z.input<typeof createApiTokenRequestSchema>;

export const createApiTokenResponseSchema = apiTokenSchema
  .extend({ token: z.string().startsWith(API_TOKEN_PREFIX) })
  .meta({ id: 'CreateApiTokenResponse' });
export type CreateApiTokenResponse = z.infer<typeof createApiTokenResponseSchema>;
