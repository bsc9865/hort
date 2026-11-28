import type { CreateRuleRequest, Rule, RuleRunResponse, UpdateRuleRequest } from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, omitUndefined, unwrap } from './client.js';

export const ruleKeys = { all: ['rules'] as const };

export const rulesQuery = queryOptions({
  queryKey: ruleKeys.all,
  queryFn: async ({ signal }): Promise<Rule[]> =>
    (await unwrap(api.GET('/rules', { signal }))).items,
});

export function createRule(body: CreateRuleRequest): Promise<Rule> {
  return unwrap(
    api.POST('/rules', {
      body: {
        name: body.name,
        query: body.query,
        actions: body.actions,
        onSave: body.onSave ?? true,
        onSchedule: body.onSchedule ?? false,
        enabled: body.enabled ?? true,
      },
    }),
  );
}

export function updateRule(id: string, body: UpdateRuleRequest): Promise<Rule> {
  return unwrap(api.PATCH('/rules/{id}', { params: { path: { id } }, body: omitUndefined(body) }));
}

export async function deleteRule(id: string): Promise<void> {
  await unwrap(api.DELETE('/rules/{id}', { params: { path: { id } } }));
}

export function runRuleNow(id: string): Promise<RuleRunResponse> {
  return unwrap(api.POST('/rules/{id}/run', { params: { path: { id } } }));
}
