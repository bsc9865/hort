import { join } from 'node:path';
import type { Db } from '@hort/db';
import { JobWorker } from '@hort/jobs';
import { AssetStore } from './assets/store.js';
import { fetchMetadataJob } from './bookmarks/fetch-metadata-job.js';
import type { Config } from './config.js';
import type { Logger } from './logger.js';
import { MetadataService } from './metadata/service.js';

export interface Services {
  assets: AssetStore;
  metadata: MetadataService;
  worker: JobWorker;
}

export interface ServiceOverrides {
  /** Address policy for outgoing fetches (tests); default derives from config. */
  isAllowedAddress?: (address: string) => boolean;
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
  const worker = new JobWorker({
    db,
    logger,
    definitions: [fetchMetadataJob({ db, metadata, logger })],
  });
  return { assets, metadata, worker };
}
