import { describe, expect, it } from 'vitest';
import { NEW_REVIEW, nextReview, type ReviewState } from './review.js';

const now = new Date('2026-01-01T00:00:00Z');
const days = (due: Date) => Math.round((due.getTime() - now.getTime()) / 86_400_000);

describe('nextReview', () => {
  it('grows intervals with good answers: 1, 3, then times ease', () => {
    let state: ReviewState = NEW_REVIEW;
    const seen: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const next = nextReview(state, 'good', now);
      seen.push(days(next.dueAt));
      state = next;
    }
    expect(seen).toEqual([1, 3, 8, 20]);
  });

  it('starts over on "again", lowers ease on hard answers and never below 1.3×', () => {
    const learned: ReviewState = { intervalDays: 20, ease: 250, reps: 4 };
    expect(nextReview(learned, 'again', now)).toMatchObject({
      intervalDays: 1,
      reps: 0,
      ease: 230,
    });
    expect(nextReview(learned, 'hard', now)).toMatchObject({ intervalDays: 24, ease: 235 });
    expect(nextReview({ ...learned, ease: 135 }, 'again', now).ease).toBe(130);
    expect(nextReview(learned, 'easy', now)).toMatchObject({ intervalDays: 67, ease: 265 });
    expect(nextReview(NEW_REVIEW, 'easy', now).intervalDays).toBe(3);
  });
});
