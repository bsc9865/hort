import type { Db } from '@hort/db';
import { defineJob } from '@hort/jobs';
import { z } from 'zod';
import { deliver, WEBHOOK_DELIVERY } from './service.js';

/** Sends one webhook delivery; failures retry with the queue's backoff (up to 6 attempts). */
export function webhookDeliveryJob(deps: {
  db: Db;
  isAllowedAddress?: ((address: string) => boolean) | undefined;
}) {
  return defineJob({
    type: WEBHOOK_DELIVERY,
    payload: z.object({ deliveryId: z.string() }),
    timeoutMs: 30_000,
    async handler({ deliveryId }, { isLastAttempt }) {
      await deliver(deps.db, deliveryId, {
        isLastAttempt,
        ...(deps.isAllowedAddress ? { isAllowedAddress: deps.isAllowedAddress } : {}),
      });
    },
  });
}
