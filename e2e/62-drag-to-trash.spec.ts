import type { Page } from '@playwright/test';
import { FIXTURE_ORIGIN, ensureAdmin, expect, login, resetViews, test } from './fixtures.js';

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
  await resetViews(page.request);
});

/** Drags a bookmark's title with the mouse onto the trash zone that appears meanwhile. */
async function dragToTrash(page: Page, title: string) {
  // The title link (the picture links to the same page).
  const link = page
    .getByRole('list', { name: 'Bookmarks' })
    .getByRole('link', { name: title })
    .first();
  const zone = page.getByTestId('trash-drop-zone');
  await expect(zone).toHaveCount(0);
  await link.hover();
  await page.mouse.down();
  const box = await link.boundingBox();
  await page.mouse.move((box?.x ?? 0) + 30, (box?.y ?? 0) + 30, { steps: 5 });
  await expect(zone).toBeVisible();
  await expect(zone).toHaveText('Drop here: move to the trash');
  const target = await zone.boundingBox();
  await page.mouse.move(
    (target?.x ?? 0) + (target?.width ?? 0) / 2,
    (target?.y ?? 0) + (target?.height ?? 0) / 2,
    { steps: 10 },
  );
  await page.mouse.up();
  await expect(zone).toHaveCount(0);
}

test('a bookmark dragged onto the trash zone goes to the trash, with Undo (#7)', async ({
  page,
}) => {
  const collection = (await (
    await page.request.post('/api/collections', { data: { name: 'Drag to trash' } })
  ).json()) as { id: string };
  for (const name of ['Trash Me One', 'Trash Me Two']) {
    await page.request.post('/api/bookmarks', {
      data: {
        url: `${FIXTURE_ORIGIN}/article?trash=${name.split(' ').at(-1) ?? ''}`,
        title: name,
        collectionIds: [collection.id],
      },
    });
  }
  const list = page.getByRole('list', { name: 'Bookmarks' });

  // Compact layout.
  await page.goto(`/library?collection=${collection.id}`);
  await dragToTrash(page, 'Trash Me One');
  await expect(page.getByText('Moved 1 bookmark to the trash.')).toBeVisible();
  await expect(list.getByRole('link', { name: 'Trash Me One' })).toHaveCount(0);
  // Undo brings it back.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(list.getByRole('link', { name: 'Trash Me One' }).first()).toBeVisible();

  // Cards layout: the same.
  await page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Cards' }).click();
  await dragToTrash(page, 'Trash Me Two');
  await expect(page.getByText('Moved 1 bookmark to the trash.')).toBeVisible();
  await expect(list.getByRole('link', { name: 'Trash Me Two' })).toHaveCount(0);
  await page.goto('/library?view=trash');
  await expect(list.getByRole('link', { name: 'Trash Me Two' }).first()).toBeVisible();
});
