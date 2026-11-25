/**
 * Writes the OpenAPI document to a file without starting the server.
 * Usage: tsx src/scripts/export-openapi.ts <output.json>
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openDatabase, runMigrations } from '@hort/db';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { silentLogger } from '../logger.js';
import { createServices } from '../services.js';
import { readVersion } from '../version.js';

const output = process.argv[2];
if (!output) {
  console.error('Usage: export-openapi <output.json>');
  process.exit(1);
}

const database = openDatabase(':memory:');
runMigrations(database.db);
const config = loadConfig({ NODE_ENV: 'development' });
const app = createApp({
  config,
  db: database.db,
  version: readVersion(),
  logger: silentLogger,
  services: createServices(config, database.db, silentLogger),
});
const res = await app.request('/api/openapi.json');
const doc: unknown = await res.json();
database.close();

writeFileSync(resolve(output), `${JSON.stringify(doc, null, 2)}\n`);
console.log(`OpenAPI document written to ${output}`);
