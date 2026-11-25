import {
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  type ApiError,
  type ErrorCode,
  type FieldIssue,
} from '@hort/shared';
import type { ZodError } from 'zod';

/** Typed application error; rendered by the global error handler as an `ApiError` body. */
export class AppError extends Error {
  readonly status: (typeof ERROR_HTTP_STATUS)[ErrorCode];

  constructor(
    readonly code: ErrorCode,
    message: string = code,
    readonly issues?: FieldIssue[],
  ) {
    super(message);
    this.name = 'AppError';
    this.status = ERROR_HTTP_STATUS[code];
  }
}

export function errorBody(code: ErrorCode, message: string, issues?: FieldIssue[]): ApiError {
  return { error: issues ? { code, message, issues } : { code, message } };
}

export function issuesFromZod(error: ZodError): FieldIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.filter((p): p is string | number => typeof p !== 'symbol'),
    code: issue.code,
  }));
}

/** Maps a plain HTTP status (e.g. from Hono's HTTPException) to the closest error code. */
export function codeForStatus(status: number): ErrorCode {
  const exact = ERROR_CODES.find((code) => ERROR_HTTP_STATUS[code] === status);
  if (exact) return exact;
  return status >= 500 ? 'INTERNAL' : 'VALIDATION_FAILED';
}
