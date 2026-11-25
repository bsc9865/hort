import { z } from 'zod';

/** Only same-app paths are allowed as post-login redirect targets (no open redirects). */
export function safeRedirect(target: unknown, fallback = '/'): string {
  return typeof target === 'string' &&
    target.startsWith('/') &&
    !target.startsWith('//') &&
    !target.startsWith('/\\')
    ? target
    : fallback;
}

export const redirectSearchSchema = z.object({
  redirect: z.string().optional().catch(undefined),
});
