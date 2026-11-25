import { apiErrorSchema } from '@hort/shared';

/** OpenAPI response object for a JSON body. */
export const json = <T>(schema: T, description: string) => ({
  description,
  content: { 'application/json': { schema } },
});

/** OpenAPI response object for an ApiError body. */
export const jsonError = (description: string) => json(apiErrorSchema, description);

/** JSON request body. */
export const jsonBody = <T>(schema: T) => ({
  body: { required: true, content: { 'application/json': { schema } } },
});

/** Routes usable with the session cookie or an API token (`Authorization: Bearer`). */
export const security = [{ session: [] }, { bearer: [] }];
/** Account and token management: a real sign-in (session) only. */
export const sessionSecurity = [{ session: [] }];
