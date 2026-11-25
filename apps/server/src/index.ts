import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { openDatabase, runMigrations } from '@hort/db';
import { createApp } from './app.js';
import { deleteExpiredSessions } from './auth/sessions.js';
import { ConfigError, loadConfig } from './config.js';
import { consoleLogger as logger } from './logger.js';
import { readVersion } from './version.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

function main() {
  const config = loadConfig(process.env);
  const version = readVersion();
  const databasePath = join(config.dataDir, 'hort.db');
  const database = openDatabase(databasePath);
  runMigrations(database.db);
  logger.info('Database ready', { path: databasePath });

  const app = createApp({ config, db: database.db, version, logger });

  const cleanup = () => {
    const removed = deleteExpiredSessions(database.db);
    if (removed > 0) logger.info('Removed expired sessions', { removed });
  };
  cleanup();
  const cleanupTimer = setInterval(cleanup, 60 * 60 * 1000);
  cleanupTimer.unref();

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
    server.close(() => {
      database.close();
      process.exit(0);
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
