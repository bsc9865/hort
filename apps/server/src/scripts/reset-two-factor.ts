/**
 * Emergency reset for an account whose authenticator app and recovery codes are lost:
 *   docker compose exec hort node dist/scripts/reset-two-factor.js user@example.org
 * Turns two-factor sign-in off for that account and signs out its sessions (ADR 0038).
 */
import { join } from 'node:path';
import { eq, openDatabase, recoveryCodes, runMigrations, sessions, users } from '@hort/db';
import { emailSchema } from '@hort/shared';
import { loadConfig } from '../config.js';

const parsed = emailSchema.safeParse(process.argv[2] ?? '');
if (!parsed.success) {
  console.error('Usage: node dist/scripts/reset-two-factor.js <email>');
  process.exit(2);
}
const config = loadConfig(process.env);
const database = openDatabase(join(config.dataDir, 'hort.db'));
runMigrations(database.db);
const db = database.db;
const user = db.select().from(users).where(eq(users.email, parsed.data)).get();
if (!user) {
  console.error(`No account with the email ${parsed.data}`);
  database.close();
  process.exit(1);
}
db.transaction((tx) => {
  tx.update(users)
    .set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, updatedAt: new Date() })
    .where(eq(users.id, user.id))
    .run();
  tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, user.id)).run();
  tx.delete(sessions).where(eq(sessions.userId, user.id)).run();
});
database.close();
console.log(`Two-factor sign-in is off for ${parsed.data}; sign in with the password now.`);
