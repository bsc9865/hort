import { eq, sql, instanceSettings, users, type DbExecutor } from '@hort/db';

import { z } from 'zod';

const REGISTRATION_OPEN_KEY = 'registrationOpen';

export function hasUsers(db: DbExecutor): boolean {
  return (
    db
      .select({ one: sql`1` })
      .from(users)
      .limit(1)
      .get() !== undefined
  );
}

/** Registration is always open while no user exists; afterwards it is closed unless an admin opened it. */
export function isRegistrationOpen(db: DbExecutor): boolean {
  if (!hasUsers(db)) return true;
  const row = db
    .select()
    .from(instanceSettings)
    .where(eq(instanceSettings.key, REGISTRATION_OPEN_KEY))
    .get();
  return z.boolean().catch(false).parse(row?.value);
}

export function setRegistrationOpen(db: DbExecutor, open: boolean): void {
  db.insert(instanceSettings)
    .values({ key: REGISTRATION_OPEN_KEY, value: open })
    .onConflictDoUpdate({
      target: instanceSettings.key,
      set: { value: open, updatedAt: new Date() },
    })
    .run();
}
