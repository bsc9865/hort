import { z } from 'zod';

/**
 * Machine-readable error codes returned by the API.
 * Clients translate them via the `errors.<code>` keys in `@hort/i18n`.
 */
export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'INTERNAL',
  'INVALID_CREDENTIALS',
  'EMAIL_TAKEN',
  'REGISTRATION_CLOSED',
  /** The page could not be fetched (network error, timeout, HTTP error, too large). */
  'FETCH_FAILED',
  /** The URL points to a blocked address (private network) or uses a forbidden scheme. */
  'URL_NOT_ALLOWED',
  /** An uploaded file exceeds the size limit. */
  'FILE_TOO_LARGE',
  /** The uploaded file is not a bookmarks export Hort can read. */
  'INVALID_IMPORT_FILE',
  /** A shared link is password protected; unlock it first. */
  'PASSWORD_REQUIRED',
  /** Link checks are turned off (by the administrator or in your settings). */
  'LINK_CHECK_DISABLED',
  /** The two-factor code (or recovery code) is wrong. */
  'INVALID_TWO_FACTOR_CODE',
  /** The sign-in step for the second factor timed out; sign in again. */
  'TWO_FACTOR_EXPIRED',
  /** The invite or password reset link is unknown, used or expired. */
  'LINK_INVALID',
  /** The AI feature is not available (not set up, switched off, or turned off by you). */
  'AI_UNAVAILABLE',
  /** The model server could not be reached or gave no usable answer. */
  'AI_PROVIDER_FAILED',
  /** The request body is larger than the server accepts. */
  'REQUEST_TOO_LARGE',
  /** This account signs in with single sign-on; passwords are turned off for it. */
  'SSO_REQUIRED',
  /** The administrator turned public links or feeds off for this instance. */
  'SHARING_DISABLED',
  /** An app sign-in code is unknown, used, expired or does not match its verifier. */
  'APP_GRANT_INVALID',
  /** The change feed no longer reaches back to `since` (ADR 0086): load everything again. */
  'SYNC_RESYNC_REQUIRED',
  /** An `Idempotency-Key` was used before for a different request. */
  'IDEMPOTENCY_KEY_REUSED',
  /** A request with this `Idempotency-Key` is still running. */
  'IDEMPOTENCY_IN_PROGRESS',
  /** A client-chosen id already belongs to something else. */
  'ID_TAKEN',
] as const;

export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

/** Default HTTP status for each error code. */
export const ERROR_HTTP_STATUS = {
  VALIDATION_FAILED: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  INVALID_CREDENTIALS: 401,
  EMAIL_TAKEN: 409,
  REGISTRATION_CLOSED: 403,
  FETCH_FAILED: 502,
  URL_NOT_ALLOWED: 422,
  FILE_TOO_LARGE: 413,
  INVALID_IMPORT_FILE: 422,
  PASSWORD_REQUIRED: 401,
  LINK_CHECK_DISABLED: 409,
  INVALID_TWO_FACTOR_CODE: 401,
  TWO_FACTOR_EXPIRED: 401,
  LINK_INVALID: 410,
  AI_UNAVAILABLE: 409,
  AI_PROVIDER_FAILED: 502,
  REQUEST_TOO_LARGE: 413,
  SSO_REQUIRED: 403,
  SHARING_DISABLED: 403,
  APP_GRANT_INVALID: 400,
  SYNC_RESYNC_REQUIRED: 410,
  IDEMPOTENCY_KEY_REUSED: 422,
  IDEMPOTENCY_IN_PROGRESS: 409,
  ID_TAKEN: 409,
} as const satisfies Record<ErrorCode, number>;

/**
 * Issue codes that make an error more precise, translated as `errorReason.<code>` (the error
 * code stays as it was, for older clients): only the password was wrong; no account has this
 * email; that is the owner, or a member already; smart lists cannot be shared.
 */
export const ERROR_REASONS = [
  'wrong_password',
  'no_account',
  'is_owner',
  'already_member',
  'smart_list',
] as const;
export type ErrorReason = (typeof ERROR_REASONS)[number];
export const isErrorReason = (value: string): value is ErrorReason =>
  (ERROR_REASONS as readonly string[]).includes(value);

export const fieldIssueSchema = z.object({
  path: z.array(z.union([z.string(), z.number()])),
  code: z.string(),
});
export type FieldIssue = z.infer<typeof fieldIssueSchema>;

/** Body of every non-2xx API response. */
export const apiErrorSchema = z
  .object({
    error: z.object({
      code: errorCodeSchema,
      /** English developer-facing message; never shown to end users untranslated. */
      message: z.string(),
      issues: z.array(fieldIssueSchema).optional(),
    }),
  })
  .meta({ id: 'ApiError' });
export type ApiError = z.infer<typeof apiErrorSchema>;
