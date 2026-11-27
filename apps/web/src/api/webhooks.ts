import type {
  CreateWebhookRequest,
  UpdateWebhookRequest,
  Webhook,
  WebhookDelivery,
  WebhookWithSecret,
} from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, omitUndefined, unwrap } from './client.js';

export const webhookKeys = {
  all: ['webhooks'] as const,
  list: () => [...webhookKeys.all, 'list'] as const,
  deliveries: (id: string) => [...webhookKeys.all, 'deliveries', id] as const,
};

export const webhooksQuery = queryOptions({
  queryKey: webhookKeys.list(),
  queryFn: async ({ signal }): Promise<Webhook[]> =>
    (await unwrap(api.GET('/webhooks', { signal }))).items,
});

/** Recent deliveries; polls while one is still pending. */
export function deliveriesQuery(id: string) {
  return queryOptions({
    queryKey: webhookKeys.deliveries(id),
    queryFn: async ({ signal }): Promise<WebhookDelivery[]> =>
      (await unwrap(api.GET('/webhooks/{id}/deliveries', { params: { path: { id } }, signal })))
        .items,
    refetchInterval: (query) =>
      query.state.data?.some((delivery) => delivery.status === 'pending') ? 2000 : false,
  });
}

export function createWebhook(body: CreateWebhookRequest): Promise<WebhookWithSecret> {
  return unwrap(api.POST('/webhooks', { body }));
}

export function updateWebhook(id: string, body: UpdateWebhookRequest): Promise<Webhook> {
  return unwrap(
    api.PATCH('/webhooks/{id}', { params: { path: { id } }, body: omitUndefined(body) }),
  );
}

export async function deleteWebhook(id: string): Promise<void> {
  await unwrap(api.DELETE('/webhooks/{id}', { params: { path: { id } } }));
}

export function rotateSecret(id: string): Promise<WebhookWithSecret> {
  return unwrap(api.POST('/webhooks/{id}/secret', { params: { path: { id } } }));
}

export function sendTest(id: string): Promise<WebhookDelivery> {
  return unwrap(api.POST('/webhooks/{id}/test', { params: { path: { id } } }));
}
