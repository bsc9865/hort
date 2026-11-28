import { z } from 'zod';
import { smartQuerySchema } from './collection.js';
import { tagListSchema } from './tag.js';

/** Rules per user (ADR 0045); generous, but keeps every save cheap. */
export const RULES_MAX = 100;
export const RULE_ACTIONS_MAX = 10;
export const RULE_NAME_MAX = 200;

export const RULE_ACTION_TYPES = [
  'addTags',
  'removeTags',
  'addToCollection',
  'moveToCollection',
  'addToGroup',
  'archive',
  'moveToCatalog',
  'markRead',
  'pin',
] as const;
export type RuleActionType = (typeof RULE_ACTION_TYPES)[number];

const nonEmptyTags = tagListSchema.refine((names) => names.length > 0, {
  error: 'At least one tag is required',
});
const idSchema = z.string().min(1).max(64);

export const ruleActionSchema = z
  .discriminatedUnion('type', [
    /** Tags are added with origin "rule"; missing tags are created. */
    z.object({ type: z.literal('addTags'), tags: nonEmptyTags }),
    z.object({ type: z.literal('removeTags'), tags: nonEmptyTags }),
    z.object({ type: z.literal('addToCollection'), collectionId: idSchema }),
    /** The only collection of the bookmark afterwards. */
    z.object({ type: z.literal('moveToCollection'), collectionId: idSchema }),
    /** Places the bookmark in a cockpit group (once). */
    z.object({ type: z.literal('addToGroup'), groupId: idSchema }),
    /** Archives the page (when archiving is available and it has no copy yet). */
    z.object({ type: z.literal('archive') }),
    z.object({ type: z.literal('moveToCatalog') }),
    z.object({ type: z.literal('markRead') }),
    z.object({ type: z.literal('pin') }),
  ])
  .meta({ id: 'RuleAction' });
export type RuleAction = z.infer<typeof ruleActionSchema>;

const actionListSchema = z.array(ruleActionSchema).min(1).max(RULE_ACTIONS_MAX);

export const ruleSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    /** Condition in the search language (docs/search.md); trash is never matched. */
    query: z.string(),
    /** Runs on new bookmarks once their title and description are loaded (not for imports). */
    onSave: z.boolean(),
    /** Runs once a day over the whole library. */
    onSchedule: z.boolean(),
    enabled: z.boolean(),
    actions: z.array(ruleActionSchema),
    lastRunAt: z.iso.datetime().nullable(),
    /** Bookmarks changed by the last run (0 when nothing needed to change). */
    lastAffected: z.number().int().nonnegative(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Rule' });
export type Rule = z.infer<typeof ruleSchema>;

export const ruleListSchema = z.object({ items: z.array(ruleSchema) }).meta({ id: 'RuleList' });
export type RuleList = z.infer<typeof ruleListSchema>;

export const createRuleRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(RULE_NAME_MAX),
    query: smartQuerySchema,
    onSave: z.boolean().default(true),
    onSchedule: z.boolean().default(false),
    enabled: z.boolean().default(true),
    actions: actionListSchema,
  })
  .meta({ id: 'CreateRuleRequest' });
export type CreateRuleRequest = z.input<typeof createRuleRequestSchema>;

export const updateRuleRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(RULE_NAME_MAX),
    query: smartQuerySchema,
    onSave: z.boolean(),
    onSchedule: z.boolean(),
    enabled: z.boolean(),
    actions: actionListSchema,
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { error: 'At least one field is required' })
  .meta({ id: 'UpdateRuleRequest' });
export type UpdateRuleRequest = z.infer<typeof updateRuleRequestSchema>;

export const ruleRunResponseSchema = z
  .object({
    /** Bookmarks the run changed. */
    affected: z.number().int().nonnegative(),
    /** Undoes the run (POST /bookmarks/bulk/{id}/undo); null when nothing changed. */
    operationId: z.string().nullable(),
  })
  .meta({ id: 'RuleRunResult' });
export type RuleRunResponse = z.infer<typeof ruleRunResponseSchema>;
