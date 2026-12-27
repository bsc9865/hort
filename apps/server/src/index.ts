import { join } from 'node:path';
import { serve } from '@hono/node-server';
import {
  changeLogTriggersPresent,
  ensureSearchIndex,
  openDatabase,
  pruneChangeLog,
  runMigrations,
} from '@hort/db';
import { purgeIdempotencyKeys } from './sync/idempotency.js';
import { createApp } from './app.js';
import { deleteExpiredSessions } from './auth/sessions.js';
import { ConfigError, loadConfig } from './config.js';
import { consoleLogger as logger } from './logger.js';
import { createServices } from './services.js';
import { enqueueJob } from '@hort/jobs';
import { purgeExpiredAuditLog } from './bookmarks/bulk.js';
import { LINK_CHECK_BATCH } from './link-check/job.js';
import { sweepArchiveFiles } from './archive/service.js';
import { purgeExpiredTrash } from './trash/service.js';
import { readVersion } from './version.js';
import { enqueueDueBackup } from './backup/job.js';
import { enqueueDueUserBackups } from './user-backup/job.js';
import { enqueueDueFeedChecks } from './subscriptions/job.js';
import { enqueueAiIndex } from './ai/job.js';
import { enqueueDueRules } from './rules/job.js';
import { enqueueWatchPages } from './watch/job.js';
import { enqueueMailDigest } from './mail/digest.js';
import { enqueueInbox } from './mail/inbox.js';
import { enqueuePendingMetadataJobs } from './bookmarks/fetch-metadata-job.js';
import { proxySettings } from './fetch/proxy.js';
import { emitBookmarkEvent, snapshotForDelete } from './webhooks/service.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

function main() {
  const config = loadConfig(process.env);
  const version = readVersion();
  const databasePath = join(config.dataDir, 'hort.db');
  const database = openDatabase(databasePath);
  runMigrations(database.db);
  const searchIndex = ensureSearchIndex(database.db);
  if (searchIndex.rebuilt) logger.info('Search index rebuilt');
  if (!searchIndex.triggersPresent) {
    logger.error('Search index triggers are missing; search results may be outdated');
  }
  if (!changeLogTriggersPresent(database.db)) {
    logger.error('Change feed triggers are missing; syncing apps may miss changes (ADR 0086)');
  }
  logger.info('Database ready', { path: databasePath });
  const proxy = proxySettings();
  if (proxy.https ?? proxy.http) {
    // Without credentials in the log.
    logger.info('Outgoing proxy', {
      https: proxy.https?.host ?? null,
      http: proxy.http?.host ?? null,
      noProxy: proxy.noProxy,
    });
  }

  const services = createServices(config, database.db, logger);
  const app = createApp({ config, db: database.db, version, logger, services });
  services.worker.start();
  const pendingMetadata = enqueuePendingMetadataJobs(database.db);
  if (pendingMetadata > 0) {
    logger.info('Queued waiting page details (favicons, previews)', { count: pendingMetadata });
    services.worker.notify();
  }

  const cleanup = () => {
    const removed = deleteExpiredSessions(database.db);
    if (removed > 0) logger.info('Removed expired sessions', { removed });
    const removedJobs = services.worker.cleanup();
    if (removedJobs > 0) logger.info('Removed finished jobs', { removed: removedJobs });
    const pending = { notify: false };
    const purged = purgeExpiredTrash(database.db, new Date(), (userId, ids) => {
      const gone = snapshotForDelete(database.db, userId, ids);
      if (emitBookmarkEvent(database.db, userId, 'bookmark.deleted', gone) > 0)
        pending.notify = true;
    });
    if (pending.notify) services.worker.notify();
    if (purged > 0) logger.info('Emptied expired trash', { deleted: purged });
    const expiredUndo = purgeExpiredAuditLog(database.db);
    if (expiredUndo > 0) logger.info('Removed expired undo entries', { removed: expiredUndo });
    const prunedChanges = pruneChangeLog(database.db);
    if (prunedChanges > 0)
      logger.info('Forgot old deletions in the change feed', { removed: prunedChanges });
    purgeIdempotencyKeys(database.db);
    const removedUploads = services.uploads.sweep(database.db);
    if (removedUploads > 0) logger.info('Removed unused uploads', { removed: removedUploads });
    const swept = sweepArchiveFiles(database.db, services.archive.files);
    if (swept > 0) logger.info('Removed unused archive files', { removed: swept });
    // E-mail digests (ADR 0065): sent when due.
    if (enqueueMailDigest(database.db)) services.worker.notify();
    // Change detection (ADR 0055): due watched pages, hourly.
    if (enqueueWatchPages(database.db)) services.worker.notify();
    if (config.linkCheck) {
      // At most one batch at a time; low priority, so metadata of new bookmarks comes first.
      enqueueJob(
        database.db,
        LINK_CHECK_BATCH,
        {},
        {
          dedupeKey: LINK_CHECK_BATCH,
          maxAttempts: 1,
          priority: -1,
        },
      );
      services.worker.notify();
    }
  };
  cleanup();
  const cleanupTimer = setInterval(cleanup, 60 * 60 * 1000);
  cleanupTimer.unref();
  // Scheduled backups (ADR 0039): checked every five minutes, so they start close to their hour.
  // Daily rules (ADR 0045) are checked on the same timer.
  const checkBackup = () => {
    const backup = enqueueDueBackup(database.db);
    // Personal backups (ADR 0093) on the same timer.
    const personal = enqueueDueUserBackups(database.db);
    // Subscribed feeds (ADR 0094): checked about hourly.
    const feeds = enqueueDueFeedChecks(database.db);
    const rulesDue = enqueueDueRules(database.db);
    // Saving by e-mail (ADR 0066): new mails every five minutes.
    const inbox = enqueueInbox(database.db);
    // Semantic index (ADR 0047): picks up new and changed bookmarks.
    const index = enqueueAiIndex(database.db, config);
    if (backup || personal || feeds || rulesDue || index || inbox) services.worker.notify();
  };
  checkBackup();
  const backupTimer = setInterval(checkBackup, 5 * 60 * 1000);
  backupTimer.unref();

  const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, (info) => {
    logger.info('Hort server listening', {
      version,
      host: info.address,
      port: info.port,
      env: config.env,
    });
  });

  const shutdown = (signal: string) => {
    logger.info('Shutting down', { signal });
    clearInterval(cleanupTimer);
    clearInterval(backupTimer);
    server.close(() => {
      void Promise.allSettled([services.worker.stop(), services.archive.browser?.close()]).finally(
        () => {
          database.close();
          process.exit(0);
        },
      );
    });
    setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS).unref();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

try {
  main();
} catch (error) {
  if (error instanceof ConfigError) {
    logger.error(error.message, { problems: error.problems });
    process.exit(1);
  }
  throw error;
}
