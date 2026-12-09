import { join } from 'node:path';
import type { Db } from '@hort/db';
import { JobWorker } from '@hort/jobs';
import { AssetStore } from './assets/store.js';
import { fetchMetadataJob } from './bookmarks/fetch-metadata-job.js';
import type { Config } from './config.js';
import { createLinkChecker, type LinkChecker } from './link-check/checker.js';
import { linkCheckJob } from './link-check/job.js';
import { backupJob } from './backup/job.js';
import { userBackupJob } from './user-backup/job.js';
import { checkFeedJob } from './subscriptions/job.js';
import { waybackSaveJob } from './wayback/save.js';
import { aiIndexJob, suggestTagsJob } from './ai/job.js';
import { VectorCache } from './ai/semantic.js';
import { applyRulesJob, scheduledRulesJob } from './rules/job.js';
import { webhookDeliveryJob } from './webhooks/job.js';
import { readVersion } from './version.js';
import type { Logger } from './logger.js';
import { MetadataService } from './metadata/service.js';
import { ArchiveBrowser, findChromium } from './archive/browser.js';
import { ArchiveFiles } from './archive/files.js';
import { archiveJob } from './archive/job.js';
import { SsrfProxy } from './archive/proxy.js';
import { safeFetch } from './fetch/safe-fetch.js';
import { watchPagesJob } from './watch/job.js';
import type { PageFetcher } from './watch/service.js';
import { pdfTextJob } from './uploads/pdf-text.js';
import { UploadStore } from './uploads/store.js';
import { waybackLookupJob } from './wayback/service.js';
import { mailDigestJob } from './mail/digest.js';
import { imapInbox, inboxJob, type MailInbox } from './mail/inbox.js';
import { smtpSender, type MailSender } from './mail/mailer.js';
import { defaultIsAllowedAddress } from './fetch/safe-fetch.js';

export interface Services {
  assets: AssetStore;
  metadata: MetadataService;
  linkChecker: LinkChecker;
  worker: JobWorker;
  archive: {
    /** False when turned off (`ARCHIVE=false`) or no Chromium was found. */
    available: boolean;
    files: ArchiveFiles;
    browser: ArchiveBrowser | null;
  };
  /** Semantic search (ADR 0047): vectors in memory. */
  ai: { cache: VectorCache };
  /** Change detection (ADR 0055): how watched pages are fetched. */
  watch: { fetchPage: PageFetcher };
  /** Uploaded files (ADR 0060). */
  uploads: UploadStore;
  /** E-mail (ADR 0065) and saving by e-mail (ADR 0066). */
  mail: { send: MailSender; inbox: MailInbox };
  /** Which addresses outgoing requests started by users may reach (SSRF policy). */
  fetchPolicy: { isAllowedAddress: ((address: string) => boolean) | undefined };
}

export interface ServiceOverrides {
  /** Address policy for outgoing fetches (tests); default derives from config. */
  isAllowedAddress?: (address: string) => boolean;
  /** Pause between requests to one host during link checks (tests: 0). */
  linkCheckSpacingMs?: number;
  /** How mails are sent (tests: a fake that records them). */
  mailSender?: MailSender;
  /** Where saved-by-e-mail mails come from (tests: a fake mailbox). */
  mailInbox?: MailInbox;
  /** Browser for archiving (tests: a local Chromium or none). */
  chromiumPath?: string | null;
}

/** Wires the stateful services shared by routes and background jobs. */
export function createServices(
  config: Config,
  db: Db,
  logger: Logger,
  overrides: ServiceOverrides = {},
): Services {
  const assets = new AssetStore(db, join(config.dataDir, 'assets'));
  const isAllowedAddress =
    overrides.isAllowedAddress ?? (config.allowPrivateNetworks ? () => true : undefined);
  const metadata = new MetadataService({
    assets,
    ...(isAllowedAddress ? { isAllowedAddress } : {}),
  });
  const linkChecker = createLinkChecker(isAllowedAddress ? { isAllowedAddress } : {});
  const archiveFiles = new ArchiveFiles(join(config.dataDir, 'archive'));
  const chromiumPath =
    overrides.chromiumPath === undefined
      ? config.archive
        ? findChromium(config.chromiumPath)
        : null
      : overrides.chromiumPath;
  const allowed = isAllowedAddress ?? defaultIsAllowedAddress;
  const browser = chromiumPath ? new ArchiveBrowser(chromiumPath, new SsrfProxy(allowed)) : null;
  if (config.archive && !chromiumPath) {
    logger.info('Archiving unavailable: no Chromium found (set CHROMIUM_PATH)');
  }
  const vectorCache = new VectorCache();
  const sendMail = overrides.mailSender ?? smtpSender;
  const uploads = new UploadStore(join(config.dataDir, 'uploads'));
  const inbox = overrides.mailInbox ?? imapInbox;
  const fetchPage: PageFetcher = (url, signal) =>
    safeFetch(url, {
      maxBytes: 5 * 1024 * 1024,
      timeoutMs: 20_000,
      accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
      ...(signal ? { signal } : {}),
      ...(isAllowedAddress ? { isAllowedAddress } : {}),
    });
  const ruleDeps = {
    db,
    archiveAvailable: browser !== null,
    logger,
    notify: () => {
      worker.notify();
    },
  };
  const worker = new JobWorker({
    db,
    logger,
    definitions: [
      applyRulesJob(ruleDeps),
      aiIndexJob({ db, config, cache: vectorCache, logger }),
      suggestTagsJob({ db, config, logger }),
      watchPagesJob({ db, fetchPage, logger }),
      mailDigestJob({ db, send: sendMail, origin: config.publicOrigin, logger }),
      inboxJob({ db, inbox, archiveAvailable: browser !== null, logger }),
      checkFeedJob({ db, archiveAvailable: browser !== null, logger, isAllowedAddress }),
      waybackSaveJob({ db, saveUrl: config.waybackSaveUrl, logger, isAllowedAddress }),
      pdfTextJob({ db, uploads, logger }),
      waybackLookupJob({
        db,
        apiUrl: config.waybackApiUrl,
        logger,
        ...(isAllowedAddress ? { isAllowedAddress } : {}),
      }),
      scheduledRulesJob(ruleDeps),
      fetchMetadataJob({ db, config, metadata, logger }),
      linkCheckJob({
        db,
        checker: linkChecker,
        ...(overrides.linkCheckSpacingMs === undefined
          ? {}
          : { spacingMs: overrides.linkCheckSpacingMs }),
      }),
      backupJob({ db, dataDir: config.dataDir, version: readVersion(), logger }),
      userBackupJob({ db, version: readVersion(), logger, isAllowedAddress }),
      webhookDeliveryJob({ db, isAllowedAddress }),
      archiveJob({
        db,
        files: archiveFiles,
        browser,
        assets,
        isAllowedAddress: allowed,
        logger,
      }),
    ],
  });
  return {
    assets,
    metadata,
    linkChecker,
    worker,
    archive: { available: browser !== null, files: archiveFiles, browser },
    ai: { cache: vectorCache },
    watch: { fetchPage },
    uploads,
    mail: { send: sendMail, inbox },
    fetchPolicy: { isAllowedAddress },
  };
}
