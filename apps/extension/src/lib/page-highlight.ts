import { z } from 'zod';

/** Context saved around a highlight, as the reader view anchors it (ADR 0071). */
export const CONTEXT_LENGTH = 32;

export const highlightMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hort-highlight'),
    url: z.url(),
    title: z.string().max(500),
    text: z.string().min(1).max(5000),
    prefix: z.string().max(64),
    suffix: z.string().max(64),
  }),
  z.object({ type: z.literal('hort-highlights'), url: z.url() }),
]);
export type HighlightMessage = z.infer<typeof highlightMessageSchema>;

export type HighlightReply = { ok: true; texts: string[] } | { ok: false; error: string };

/** The selected text with up to 32 characters of context before and after it. */
export function selectionContext(
  whole: string,
  start: number,
  end: number,
): { text: string; prefix: string; suffix: string } {
  return {
    text: whole.slice(start, end),
    prefix: whole.slice(Math.max(0, start - CONTEXT_LENGTH), start),
    suffix: whole.slice(end, end + CONTEXT_LENGTH),
  };
}
