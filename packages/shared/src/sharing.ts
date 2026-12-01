import { z } from 'zod';

/** What people on this instance may make reachable without signing in (ADR 0082). */
export const sharingSettingsSchema = z
  .object({
    /** Public read-only links to collections and cockpit tabs. */
    publicLinks: z.boolean(),
    /** RSS feeds of collections (secret address, no sign-in). */
    publicFeeds: z.boolean(),
  })
  .meta({ id: 'SharingSettings' });
export type SharingSettings = z.infer<typeof sharingSettingsSchema>;
