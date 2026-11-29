import { randomBytes } from 'node:crypto';
import { eq, inboxTokens, instanceSettings, users, type Db, type DbExecutor } from '@hort/db';
import { defineJob, enqueueJob } from '@hort/jobs';
import { BATCH_MAX, type InboxSettings, type UpdateInboxSettings } from '@hort/shared';
import { ImapFlow } from 'imapflow';
import { parseHTML } from 'linkedom';
import { z } from 'zod';
import { archivesOnSave, enqueueArchive } from '../archive/service.js';
import { createBookmarksBatch } from '../bookmarks/batch.js';
import { AppError } from '../errors.js';
import type { Logger } from '../logger.js';
import { emitBookmarkEvent } from '../webhooks/service.js';

const KEY = 'mail-inbox';
/** Links taken from one mail at most. */
const LINKS_PER_MAIL = 20;
/** Mails handled per run (the next run continues). */
const MAILS_PER_RUN = 50;

const storedSchema = z.object({
  enabled: z.boolean(),
  host: z.string(),
  port: z.number().int(),
  tls: z.boolean(),
  username: z.string(),
  password: z.string(),
  mailbox: z.string(),
  address: z.string(),
});
export type StoredInboxSettings = z.infer<typeof storedSchema>;

export const DEFAULT_INBOX_SETTINGS: StoredInboxSettings = {
  enabled: false,
  host: '',
  port: 993,
  tls: true,
  username: '',
  password: '',
  mailbox: 'INBOX',
  address: '',
};

export function loadInboxSettings(db: DbExecutor): StoredInboxSettings {
  const value = db
    .select()
    .from(instanceSettings)
    .where(eq(instanceSettings.key, KEY))
    .get()?.value;
  const parsed = storedSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_INBOX_SETTINGS;
}

export function toApiInboxSettings(stored: StoredInboxSettings): InboxSettings {
  const { password, ...rest } = stored;
  return { ...rest, hasPassword: password !== '' };
}

const addressPattern = /^([^\s@+]+)@([^\s@]+\.[^\s@]+)$/;

export function saveInboxSettings(
  db: DbExecutor,
  update: UpdateInboxSettings,
): StoredInboxSettings {
  const current = loadInboxSettings(db);
  const next: StoredInboxSettings = { ...update, password: update.password ?? current.password };
  if (next.enabled) {
    const missing = [
      ...(next.host === '' ? [['host']] : []),
      ...(addressPattern.test(next.address) ? [] : [['address']]),
    ];
    if (missing.length > 0) {
      throw new AppError(
        'VALIDATION_FAILED',
        'Server and a plain address (without "+") are needed to switch saving by e-mail on',
        missing.map((path) => ({ path, code: 'required' })),
      );
    }
  }
  db.insert(instanceSettings)
    .values({ key: KEY, value: next })
    .onConflictDoUpdate({
      target: instanceSettings.key,
      set: { value: next, updatedAt: new Date() },
    })
    .run();
  return next;
}

export const inboxEnabled = (db: DbExecutor) => {
  const settings = loadInboxSettings(db);
  return settings.enabled && settings.host !== '' && addressPattern.test(settings.address);
};

/** The person's address `local+token@domain` (token created on first use), or null when off. */
export function inboxAddress(db: Db, userId: string, rotate = false): string | null {
  const settings = loadInboxSettings(db);
  const match = addressPattern.exec(settings.address);
  if (!inboxEnabled(db) || !match) return null;
  let token = db.select().from(inboxTokens).where(eq(inboxTokens.userId, userId)).get()?.token;
  if (!token || rotate) {
    // 96 bits, lower case only: mail addresses are case-insensitive.
    token = randomBytes(12).toString('hex');
    db.insert(inboxTokens)
      .values({ userId, token })
      .onConflictDoUpdate({ target: inboxTokens.userId, set: { token, createdAt: new Date() } })
      .run();
  }
  return `${match[1] ?? ''}+${token}@${match[2] ?? ''}`;
}

/** The token of a "local+token@domain" recipient matching the inbox address. */
export function tokenFromRecipients(recipients: string[], address: string): string | null {
  const match = addressPattern.exec(address);
  if (!match) return null;
  const local = (match[1] ?? '').toLowerCase();
  const domain = (match[2] ?? '').toLowerCase();
  for (const recipient of recipients) {
    const parsed = /^([^\s@+]+)\+([a-z0-9]+)@([^\s@]+)$/i.exec(recipient.trim());
    if (parsed?.[1]?.toLowerCase() === local && parsed[3]?.toLowerCase() === domain) {
      return (parsed[2] ?? '').toLowerCase();
    }
  }
  return null;
}

/**
 * Link targets and text of an HTML mail, parsed (not matched with patterns, which can be slowed
 * down to a crawl by crafted mails).
 */
function htmlLinkText(html: string): string {
  const { document } = parseHTML(
    `<!DOCTYPE html><html><body>${html.slice(0, 1024 * 1024)}</body></html>`,
  ) as unknown as {
    document: {
      querySelectorAll: (
        selector: string,
      ) => Iterable<{ getAttribute: (name: string) => string | null; remove: () => void }>;
      body: { textContent: string | null } | null;
    };
  };
  // Styles and scripts are no text (and would turn tracking-pixel URLs into bookmarks).
  for (const element of [...document.querySelectorAll('style, script, head')]) element.remove();
  const hrefs = [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href') ?? '');
  return `${hrefs.join(' ')} ${document.body?.textContent ?? ''}`;
}

const URL_PATTERN = /\bhttps?:\/\/[^\s<>"'()]+[^\s<>"'().,;:!?]/gi;

/**
 * What a mail saves (ADR 0066): its web links (from the text, else from the HTML, each once),
 * and the subject as the title when it carries exactly one link.
 */
export function linksFromMail(mail: { subject: string; text: string; html: string }): {
  urls: string[];
  title: string | null;
} {
  const source = mail.text.trim() !== '' ? mail.text : htmlLinkText(mail.html);
  const urls = [...new Set(source.match(URL_PATTERN) ?? [])].slice(0, LINKS_PER_MAIL);
  const subject = mail.subject.replace(/^\s*(fwd?|wg|aw|re):\s*/i, '').trim();
  const title =
    urls.length === 1 && subject !== '' && !/^https?:\/\//i.test(subject) ? subject : null;
  return { urls, title };
}

export interface InboxMail {
  uid: number;
  recipients: string[];
  subject: string;
  text: string;
  html: string;
}

/** A mailbox with new mail (IMAP in production, a fake in tests). */
export interface MailInbox {
  /** Unseen mails; `done` marks them seen afterwards. */
  read(
    settings: StoredInboxSettings,
    limit: number,
  ): Promise<{ mails: InboxMail[]; done: () => Promise<void> }>;
}

/** IMAP through imapflow: unseen mails, text or HTML part decoded, then flagged \Seen. */
export const imapInbox: MailInbox = {
  async read(settings, limit) {
    const client = new ImapFlow({
      host: settings.host,
      port: settings.port,
      secure: settings.tls,
      auth: { user: settings.username, pass: settings.password },
      logger: false,
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 60_000,
    });
    await client.connect();
    const lock = await client.getMailboxLock(settings.mailbox);
    const mails: InboxMail[] = [];
    try {
      // `search` answers false when the mailbox cannot be searched: no mails then.
      const found = await client.search({ seen: false }, { uid: true });
      const uids = (found === false ? [] : (found ?? [])).slice(0, limit);
      for (const uid of uids) {
        const message = await client.fetchOne(
          String(uid),
          { envelope: true, bodyStructure: true },
          { uid: true },
        );
        if (!message) continue;
        const parts: { part: string; type: string }[] = [];
        const walk = (node: typeof message.bodyStructure) => {
          if (!node) return;
          if (node.childNodes) for (const child of node.childNodes) walk(child);
          else if (node.type === 'text/plain' || node.type === 'text/html') {
            parts.push({ part: node.part ?? '1', type: node.type });
          }
        };
        walk(message.bodyStructure);
        const read = async (type: string) => {
          const found = parts.find((p) => p.type === type);
          if (!found) return '';
          const download = await client.download(String(uid), found.part, {
            uid: true,
            maxBytes: 1024 * 1024,
          });
          if (!('content' in download) || !download.content) return '';
          const chunks: Buffer[] = [];
          for await (const chunk of download.content) chunks.push(chunk as Buffer);
          return Buffer.concat(chunks).toString('utf8');
        };
        const envelope = message.envelope;
        mails.push({
          uid,
          recipients: [...(envelope?.to ?? []), ...(envelope?.cc ?? [])].flatMap((a) =>
            a.address ? [a.address] : [],
          ),
          subject: envelope?.subject ?? '',
          text: await read('text/plain'),
          html: await read('text/html'),
        });
      }
    } catch (error) {
      lock.release();
      await client.logout();
      throw error;
    }
    return {
      mails,
      done: async () => {
        try {
          if (mails.length > 0) {
            await client.messageFlagsAdd(mails.map((m) => m.uid).join(','), ['\\Seen'], {
              uid: true,
            });
          }
        } finally {
          lock.release();
          await client.logout();
        }
      },
    };
  },
};

export const MAIL_INBOX = 'mail-inbox';

export function enqueueInbox(db: Db): boolean {
  if (!inboxEnabled(db)) return false;
  return (
    enqueueJob(db, MAIL_INBOX, {}, { dedupeKey: MAIL_INBOX, maxAttempts: 1, priority: -1 }) !== null
  );
}

/** Saves the links of new mails for the people whose "+token" address they were sent to. */
export async function processInbox(
  db: Db,
  inbox: MailInbox,
  options: { archiveAvailable: boolean; logger: Logger },
): Promise<{ mails: number; saved: number }> {
  if (!inboxEnabled(db)) return { mails: 0, saved: 0 };
  const settings = loadInboxSettings(db);
  const { mails, done } = await inbox.read(settings, MAILS_PER_RUN);
  let saved = 0;
  for (const mail of mails) {
    const token = tokenFromRecipients(mail.recipients, settings.address);
    const owner = token
      ? db
          .select({ user: users })
          .from(inboxTokens)
          .innerJoin(users, eq(users.id, inboxTokens.userId))
          .where(eq(inboxTokens.token, token))
          .get()?.user
      : undefined;
    if (!owner) continue; // Not for anyone here: marked seen, nothing saved.
    const { urls, title } = linksFromMail(mail);
    if (urls.length === 0) continue;
    const result = createBookmarksBatch(db, owner.id, {
      items: urls.slice(0, BATCH_MAX).map((url) => ({ url, ...(title ? { title } : {}) })),
      source: 'email',
      skipDuplicates: true,
    });
    if (options.archiveAvailable && archivesOnSave(owner.settings)) {
      db.transaction((tx) => {
        for (const id of result.createdIds) enqueueArchive(tx, id);
      });
    }
    emitBookmarkEvent(db, owner.id, 'bookmark.created', result.createdIds);
    saved += result.createdIds.length;
  }
  await done();
  return { mails: mails.length, saved };
}

export function inboxJob(deps: {
  db: Db;
  inbox: MailInbox;
  archiveAvailable: boolean;
  logger: Logger;
}) {
  return defineJob({
    type: MAIL_INBOX,
    payload: z.object({}),
    timeoutMs: 5 * 60 * 1000,
    async handler() {
      const result = await processInbox(deps.db, deps.inbox, deps);
      if (result.saved > 0) deps.logger.info('Saved bookmarks from e-mail', result);
    },
  });
}
