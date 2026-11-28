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

/** Saving by e-mail (ADR 0066): an IMAP mailbox the admin connects. */
const inboxShared = {
  enabled: z.boolean(),
  host: z.string().trim().max(253),
  port: z.number().int().min(1).max(65535),
  /** TLS from the start (port 993); off: plain IMAP or STARTTLS when offered. */
  tls: z.boolean(),
  username: z.string().max(500),
  mailbox: z.string().trim().min(1).max(200),
  /**
   * The mailbox's address; people get their own variant with a "+token" part, e.g.
   * hort@example.org → hort+a1b2c3@example.org (the server must deliver such addresses here).
   */
  address: z.string().trim().max(320),
};

export const inboxSettingsSchema = z
  .object({ ...inboxShared, hasPassword: z.boolean() })
  .meta({ id: 'InboxSettings' });
export type InboxSettings = z.infer<typeof inboxSettingsSchema>;

export const updateInboxSettingsSchema = z
  .object({ ...inboxShared, password: z.string().max(500).optional() })
  .meta({ id: 'UpdateInboxSettings' });
export type UpdateInboxSettings = z.infer<typeof updateInboxSettingsSchema>;

export const inboxAddressSchema = z
  .object({
    /** Your secret address for saving by e-mail; null while saving by e-mail is off. */
    address: z.string().nullable(),
  })
  .meta({ id: 'InboxAddress' });
