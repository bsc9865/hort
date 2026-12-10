import { z } from 'zod';
import { bookmarkSchema } from './bookmark.js';

/** Suggestions from usage tracking (ADR 0050); always suggestions, never automatic. */
export const USAGE_SUGGESTION_KINDS = ['cockpit', 'catalog'] as const;
export const usageSuggestionKindSchema = z.enum(USAGE_SUGGESTION_KINDS);
export type UsageSuggestionKind = z.infer<typeof usageSuggestionKindSchema>;

/** "Often used": opened at least this often, the last time within COCKPIT_SUGGEST_DAYS. */
export const COCKPIT_SUGGEST_MIN_OPENS = 5;
export const COCKPIT_SUGGEST_DAYS = 30;
export const COCKPIT_SUGGESTIONS_MAX = 10;
export const CATALOG_SUGGESTIONS_MAX = 100;
export const CATALOG_SUGGEST_MONTHS_DEFAULT = 6;
export const CATALOG_SUGGEST_MONTHS_MAX = 60;

export const usageSuggestionsSchema = z
  .object({
    /** Often opened, not in the cockpit yet: most opened first. */
    cockpit: z.array(bookmarkSchema),
    /** Not opened for `catalogMonths` months, oldest activity first (at most 100). */
    catalog: z.array(bookmarkSchema),
    catalogTotal: z.number().int().nonnegative(),
    /** The person's setting; 0 = catalog suggestions are off. */
    catalogMonths: z.number().int().nonnegative(),
  })
  .meta({ id: 'UsageSuggestions' });
export type UsageSuggestions = z.infer<typeof usageSuggestionsSchema>;

export const dismissUsageSuggestionSchema = z
  .object({ bookmarkId: z.string().min(1).max(64), kind: usageSuggestionKindSchema })
  .strict()
  .meta({ id: 'DismissUsageSuggestion' });
export type DismissUsageSuggestion = z.infer<typeof dismissUsageSuggestionSchema>;

export const REDISCOVER_RANDOM_COUNT = 3;

export const rediscoverQuerySchema = z.object({
  /** Your offset from UTC in minutes (e.g. 60 for CET), for "on this day"; default 0. */
  utcOffset: z.coerce.number().int().min(-840).max(840).default(0),
  /** Another set of random finds ("show others"); the same round gives the same set all day. */
  round: z.coerce.number().int().min(0).max(10_000).default(0),
});

/** Reminders, "on this day", a random pick and the week in numbers (ADR 0051). */
export const rediscoverSchema = z
  .object({
    /** Reminder date has come; oldest first (at most 50). */
    due: z.array(bookmarkSchema),
    /** Reminders in the next 7 days, soonest first (at most 20). */
    upcoming: z.array(bookmarkSchema),
    /** Saved on this calendar day in earlier years, most recent year first (at most 20). */
    onThisDay: z.array(bookmarkSchema),
    /** Watched pages that changed and were not looked at yet, latest change first (ADR 0055). */
    changed: z.array(bookmarkSchema).default([]),
    /** A few random bookmarks from library and catalog; ask again for others. */
    random: z.array(bookmarkSchema),
    /** The last 7 days. */
    week: z.object({
      saved: z.number().int().nonnegative(),
      opened: z.number().int().nonnegative(),
    }),
  })
  .meta({ id: 'Rediscover' });
export type Rediscover = z.infer<typeof rediscoverSchema>;
