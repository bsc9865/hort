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
