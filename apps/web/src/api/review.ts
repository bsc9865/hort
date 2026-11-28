import type { ReviewGrade, ReviewQueue, ReviewResult } from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from './client.js';

export const reviewKeys = { all: ['highlight-review'] as const };

/** Highlights due for spaced repetition (ADR 0058). */
export const reviewQueueQuery = queryOptions({
  queryKey: reviewKeys.all,
  queryFn: ({ signal }): Promise<ReviewQueue> => unwrap(api.GET('/highlights/review', { signal })),
});

export function gradeReview(highlightId: string, grade: ReviewGrade): Promise<ReviewResult> {
  return unwrap(
    api.POST('/highlights/{id}/review', {
      params: { path: { id: highlightId } },
      body: { grade },
    }),
  );
}
