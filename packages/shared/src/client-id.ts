import { z } from 'zod';

/**
 * An id the client chose for something it creates (ADR 0086), so a change made offline can be
 * referred to before the server has seen it. A UUID; one that is taken is refused (ID_TAKEN).
 */
export const clientIdSchema = z
  .uuid()
  .describe('Your own id (a UUID) for what you create, e.g. offline; refused when taken.');
