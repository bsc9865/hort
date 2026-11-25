import { z } from 'zod';

export const healthResponseSchema = z
  .object({
    status: z.literal('ok'),
    version: z.string(),
  })
  .meta({ id: 'HealthResponse' });
export type HealthResponse = z.infer<typeof healthResponseSchema>;
