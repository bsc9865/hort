import { highlights, eq } from '@hort/db';
import { reviewQueueSchema, reviewResultSchema } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';

describe('highlight review', () => {
  it('queues new and due highlights and schedules them by grade', async () => {
    const ctx = createTestApp();
    const client = createClient(ctx.app);
    await client.post('/api/auth/register', {
      email: 'ada@example.org',
      password: 'correct horse',
    });
    const { id: bookmarkId } = (await (
      await client.post('/api/bookmarks', { url: 'https://read.example/', title: 'Read' })
    ).json()) as { id: string };
    const mark = async (text: string, position: number) =>
      (
        (await (
          await client.post(`/api/bookmarks/${bookmarkId}/highlights`, {
            text,
            prefix: '',
            suffix: '',
            position,
            color: 'yellow',
            note: '',
          })
        ).json()) as { id: string }
      ).id;
    const first = await mark('First idea', 1);
    const second = await mark('Second idea', 2);
    const queue = async () =>
      reviewQueueSchema.parse(await (await client.get('/api/highlights/review')).json());

    expect((await queue()).dueCount).toBe(2);
    expect((await queue()).items[0]?.bookmark.title).toBe('Read');
    const graded = reviewResultSchema.parse(
      await (await client.post(`/api/highlights/${first}/review`, { grade: 'good' })).json(),
    );
    expect(graded.intervalDays).toBe(1);
    expect((await queue()).items.map((h) => h.text)).toEqual(['Second idea']);

    // Once due again, "again" keeps it at one day and resets the streak.
    ctx.db
      .update(highlights)
      .set({ reviewDueAt: new Date(Date.now() - 1000) })
      .where(eq(highlights.id, first))
      .run();
    expect((await queue()).dueCount).toBe(2);
    await client.post(`/api/highlights/${first}/review`, { grade: 'again' });
    const row = ctx.db.select().from(highlights).where(eq(highlights.id, first)).get();
    expect(row).toMatchObject({ reviewReps: 0, reviewIntervalDays: 1, reviewEase: 230 });

    await expectApiError(
      await client.post(`/api/highlights/${second}/review`, { grade: 'perfect' }),
      400,
      'VALIDATION_FAILED',
    );
    setRegistrationOpen(ctx.db, true);
    const bob = createClient(ctx.app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    await expectApiError(
      await bob.post(`/api/highlights/${second}/review`, { grade: 'good' }),
      404,
      'NOT_FOUND',
    );
    expect(
      reviewQueueSchema.parse(await (await bob.get('/api/highlights/review')).json()).dueCount,
    ).toBe(0);
  });
});
