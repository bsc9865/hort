import { z } from 'zod';

export const healthResponseSchema = z
  .object({
    status: z.literal('ok'),
    version: z.string(),
    /**
     * The address people and programs reach this Hort at: `PUBLIC_URL` when set, else the
     * address of this request. Links Hort hands out (invites, shares, feeds) start with it.
     */
    origin: z.string(),
  })
  .meta({ id: 'HealthResponse' });
export type HealthResponse = z.infer<typeof healthResponseSchema>;
