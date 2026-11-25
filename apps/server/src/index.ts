import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';
import { consoleLogger as logger } from './logger.js';
import { readVersion } from './version.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

function main() {
  const config = loadConfig(process.env);
  const version = readVersion();
  const app = createApp({ config, version, logger });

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
    server.close(() => process.exit(0));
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
