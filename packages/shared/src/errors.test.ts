import { describe, expect, it } from 'vitest';
import { ERROR_CODES, ERROR_HTTP_STATUS, apiErrorSchema } from './errors.js';

describe('errors', () => {
  it('maps every error code to a 4xx/5xx status', () => {
    for (const code of ERROR_CODES) {
      expect(ERROR_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
    }
  });

  it('rejects unknown error codes', () => {
    const body = { error: { code: 'NOPE', message: 'x' } };
    expect(apiErrorSchema.safeParse(body).success).toBe(false);
  });
});
