import { users, sql, eq, type Db } from '@hort/db';
import { defineJob, enqueueJob } from '@hort/jobs';
import { parseUserSettings } from '@hort/shared';
import { z } from 'zod';
import type { Logger } from '../logger.js';
import { rediscover } from '../usage/rediscover.js';
import type { MailSender } from './mailer.js';
import { digestHasContent, digestMail } from './messages.js';
import { loadMailSettings, mailEnabled } from './settings.js';

export const MAIL_DIGEST = 'mail-digest';
const DAY_MS = 24 * 60 * 60 * 1000;
/** Stored next to the settings (unknown keys survive settings updates). */
const SENT_KEY = 'mailDigestSentAt';

/** Queues the digest run (hourly, with the cleanup timer) when e-mail is set up. */
export function enqueueMailDigest(db: Db): boolean {
  if (!mailEnabled(db)) return false;
  return (
    enqueueJob(db, MAIL_DIGEST, {}, { dedupeKey: MAIL_DIGEST, maxAttempts: 1, priority: -1 }) !==
    null
  );
}

function lastSent(settings: unknown): number {
  const value = (settings as Record<string, unknown> | null)?.[SENT_KEY];
  return typeof value === 'number' ? value : 0;
}

/**
 * Sends each person who chose a daily or weekly digest their mail once it is due (ADR 0065).
 * Empty digests are skipped but count as sent, so nobody gets a burst later.
 */
export async function sendDueDigests(
  db: Db,
  send: MailSender,
  options: { origin: string | undefined; logger: Logger; now?: number },
): Promise<number> {
  if (!mailEnabled(db)) return 0;
  const mail = loadMailSettings(db);
  const now = options.now ?? Date.now();
  let sent = 0;
  for (const user of db.select().from(users).all()) {
    const choice = parseUserSettings(user.settings).mailDigest;
    if (choice === 'off') continue;
    const weekly = choice === 'weekly';
    if (now - lastSent(user.settings) < (weekly ? 7 : 1) * DAY_MS - 30 * 60 * 1000) continue;
    const data = rediscover(db, user.id, 0, now);
    if (digestHasContent(data, weekly)) {
      try {
        await send(
          mail,
          digestMail(user.email, data, { locale: user.locale, weekly, origin: options.origin }),
        );
        sent += 1;
      } catch (error) {
        // One failing address must not stop the others; the next run tries again.
        options.logger.error('Digest mail failed', {
          userId: user.id,
          error: error instanceof Error ? error.message : String(error),
        });
        continue;
      }
    }
    db.update(users)
      .set({
        settings: sql`json_set(coalesce(${users.settings}, '{}'), ${`$.${SENT_KEY}`}, ${now})`,
      })
      .where(eq(users.id, user.id))
      .run();
  }
  return sent;
}

export function mailDigestJob(deps: {
  db: Db;
  send: MailSender;
  origin: string | undefined;
  logger: Logger;
}) {
  return defineJob({
    type: MAIL_DIGEST,
    payload: z.object({}),
    timeoutMs: 10 * 60 * 1000,
    async handler() {
      const sent = await sendDueDigests(deps.db, deps.send, deps);
      if (sent > 0) deps.logger.info('Sent digest mails', { mails: sent });
    },
  });
}
