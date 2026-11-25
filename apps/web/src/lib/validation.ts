import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  emailSchema,
  passwordSchema,
} from '@hort/shared';
import type { TFunction } from 'i18next';

/** Translated client-side validation (same rules as the API, from the shared Zod schemas). */
export function validateEmail(value: string, t: TFunction): string | undefined {
  if (value.trim() === '') return t('validation.required');
  return emailSchema.safeParse(value).success ? undefined : t('validation.emailInvalid');
}

export function validateNewPassword(value: string, t: TFunction): string | undefined {
  if (value === '') return t('validation.required');
  if (passwordSchema.safeParse(value).success) return undefined;
  return value.length < PASSWORD_MIN_LENGTH
    ? t('validation.passwordTooShort', { min: PASSWORD_MIN_LENGTH })
    : t('validation.passwordTooLong', { max: PASSWORD_MAX_LENGTH });
}

export function validateRequired(value: string, t: TFunction): string | undefined {
  return value === '' ? t('validation.required') : undefined;
}
