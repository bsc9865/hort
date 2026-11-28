import { z } from 'zod';

/** How the SMTP connection is secured (ADR 0065). */
export const MAIL_SECURITY = ['tls', 'starttls', 'none'] as const;
export const mailSecuritySchema = z.enum(MAIL_SECURITY);

const shared = {
  enabled: z.boolean(),
  host: z.string().trim().max(253),
  port: z.number().int().min(1).max(65535),
  security: mailSecuritySchema,
  username: z.string().max(500),
  /** Sender, e.g. "Hort <hort@example.org>". */
  from: z.string().trim().max(500),
};

/** SMTP settings as the admin sees them: the password is never returned. */
export const mailSettingsSchema = z
  .object({ ...shared, hasPassword: z.boolean() })
  .meta({ id: 'MailSettings' });
export type MailSettings = z.infer<typeof mailSettingsSchema>;

/** Omitted `password` keeps the stored one, an empty string removes it. */
export const updateMailSettingsSchema = z
  .object({ ...shared, password: z.string().max(500).optional() })
  .meta({ id: 'UpdateMailSettings' });
export type UpdateMailSettings = z.infer<typeof updateMailSettingsSchema>;

export const mailTestResultSchema = z
  .object({ ok: z.boolean(), error: z.string().nullable(), to: z.string() })
  .meta({ id: 'MailTestResult' });
export type MailTestResult = z.infer<typeof mailTestResultSchema>;

/** E-mail digest of reminders, changed pages and the week (ADR 0065). */
export const MAIL_DIGESTS = ['off', 'daily', 'weekly'] as const;
export const mailDigestSchema = z.enum(MAIL_DIGESTS);
export type MailDigest = z.infer<typeof mailDigestSchema>;

export const forgotPasswordRequestSchema = z
  .object({ email: z.email().max(320) })
  .meta({ id: 'ForgotPasswordRequest' });
