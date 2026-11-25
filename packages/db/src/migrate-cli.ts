import { join } from 'node:path';
import { openDatabase } from './client.js';
import { runMigrations } from './migrate.js';

const dataDir = process.env.DATA_DIR ?? './data';
const path = join(dataDir, 'hort.db');
const handle = openDatabase(path);
try {
  runMigrations(handle.db);
  console.log(`Migrations applied to ${path}`);
} finally {
  handle.close();
}
