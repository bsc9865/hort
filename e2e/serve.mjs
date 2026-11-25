// Starts the built server with a fresh, throwaway data directory for E2E tests.
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dataDir = fileURLToPath(new URL('./.data', import.meta.url));
rmSync(dataDir, { recursive: true, force: true });

process.env.DATA_DIR = dataDir;
process.env.PORT ??= '4173';
process.env.HOST ??= '127.0.0.1';

await import('../apps/server/dist/index.js');
