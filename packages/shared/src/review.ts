import { z } from 'zod';
import { highlightWithBookmarkSchema } from './highlight.js';

/** Highlights reviewed per session at most (ADR 0058). */
export const REVIEW_SESSION_MAX = 20;
export const REVIEW_GRADES = ['again', 'hard', 'good', 'easy'] as const;
export const reviewGradeSchema = z.enum(REVIEW_GRADES);
export type ReviewGrade = z.infer<typeof reviewGradeSchema>;

export interface ReviewState {
  /** Days until the next review after the last one; 0 for a new highlight. */
  intervalDays: number;
  /** Ease in percent (SM-2 starts at 250 = 2.5×). */
  ease: number;
  /** Successful reviews in a row. */
  reps: number;
}

export const NEW_REVIEW: ReviewState = { intervalDays: 0, ease: 250, reps: 0 };
const EASE_MIN = 130;
const INTERVAL_MAX = 3650;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Next review (simplified SM-2): "again" starts over tomorrow; "hard" grows the interval a
 * little; "good" goes 1 → 3 days → interval × ease; "easy" a third further. Ease moves by
 * ±15/20 points and never drops below 1.3×.
 */
export function nextReview(
  state: ReviewState,
  grade: ReviewGrade,
  now: Date,
): ReviewState & { dueAt: Date } {
  let { intervalDays, ease, reps } = state;
  switch (grade) {
    case 'again':
      intervalDays = 1;
      reps = 0;
      ease -= 20;
      break;
    case 'hard':
      intervalDays = Math.max(1, Math.round(intervalDays * 1.2));
      reps += 1;
      ease -= 15;
      break;
    case 'good':
      intervalDays = reps === 0 ? 1 : reps === 1 ? 3 : Math.round((intervalDays * ease) / 100);
      reps += 1;
      break;
    case 'easy':
      intervalDays =
        reps === 0 ? 3 : Math.round(((reps === 1 ? 3 : (intervalDays * ease) / 100) * 4) / 3);
      reps += 1;
      ease += 15;
      break;
  }
  ease = Math.max(EASE_MIN, ease);
  intervalDays = Math.min(INTERVAL_MAX, Math.max(1, intervalDays));
  return { intervalDays, ease, reps, dueAt: new Date(now.getTime() + intervalDays * DAY_MS) };
}

export const reviewQueueSchema = z
  .object({
    /** Due highlights, oldest due first (at most 20 per session). */
    items: z.array(highlightWithBookmarkSchema),
    /** All highlights due now. */
    dueCount: z.number().int().nonnegative(),
  })
  .meta({ id: 'ReviewQueue' });
export type ReviewQueue = z.infer<typeof reviewQueueSchema>;

export const reviewRequestSchema = z
  .object({ grade: reviewGradeSchema })
  .strict()
  .meta({ id: 'ReviewRequest' });

export const reviewResultSchema = z
  .object({ dueAt: z.iso.datetime(), intervalDays: z.number().int().positive() })
  .meta({ id: 'ReviewResult' });
export type ReviewResult = z.infer<typeof reviewResultSchema>;
