import { describe, expect, it } from 'vitest';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  loginRequestSchema,
  registerRequestSchema,
} from './auth.js';

describe('registerRequestSchema', () => {
  const valid = { email: 'Ada@Example.org ', password: 'correct horse battery' };

  it('normalizes the email to trimmed lower case', () => {
    expect(registerRequestSchema.parse(valid).email).toBe('ada@example.org');
  });

  it('rejects invalid emails', () => {
    expect(registerRequestSchema.safeParse({ ...valid, email: 'not-an-email' }).success).toBe(
      false,
    );
  });

  it('enforces password length bounds', () => {
    const short = 'x'.repeat(PASSWORD_MIN_LENGTH - 1);
    const long = 'x'.repeat(PASSWORD_MAX_LENGTH + 1);
    expect(registerRequestSchema.safeParse({ ...valid, password: short }).success).toBe(false);
    expect(registerRequestSchema.safeParse({ ...valid, password: long }).success).toBe(false);
  });

  it('accepts only supported locales', () => {
    expect(registerRequestSchema.safeParse({ ...valid, locale: 'de' }).success).toBe(true);
    expect(registerRequestSchema.safeParse({ ...valid, locale: 'fr' }).success).toBe(false);
  });
});

describe('loginRequestSchema', () => {
  it('accepts short passwords so policy changes never lock users out', () => {
    expect(loginRequestSchema.safeParse({ email: 'a@b.de', password: 'short' }).success).toBe(true);
  });

  it('rejects an empty password', () => {
    expect(loginRequestSchema.safeParse({ email: 'a@b.de', password: '' }).success).toBe(false);
  });
});
