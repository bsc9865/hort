import { createTransport } from 'nodemailer';
import type { StoredMailSettings } from './settings.js';

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Sends one mail with the given SMTP settings (tests use a fake). */
export type MailSender = (settings: StoredMailSettings, mail: OutgoingMail) => Promise<void>;

export class MailError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'MailError';
  }
}

/** SMTP through nodemailer (ADR 0065), with short timeouts so a dead server fails fast. */
export const smtpSender: MailSender = async (settings, mail) => {
  const transport = createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.security === 'tls',
    requireTLS: settings.security === 'starttls',
    ignoreTLS: settings.security === 'none',
    ...(settings.username ? { auth: { user: settings.username, pass: settings.password } } : {}),
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  try {
    await transport.sendMail({ from: settings.from, ...mail });
  } catch (error) {
    throw new MailError(error instanceof Error ? error.message : String(error), { cause: error });
  } finally {
    transport.close();
  }
};
