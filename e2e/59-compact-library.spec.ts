import {
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  resetViews,
  test,
} from './fixtures.js';

// The default for everyone who has not picked a layout (ADR 0091).
test.use({ libraryLayout: 'compact' });

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
  await resetViews(page.request);
});

test('compact library: one line per bookmark, actions on hover and in the menu', async ({
  page,
}) => {
  const title = `Compact Row ${String(Date.now())}`;
  const res = await page.request.post('/api/bookmarks', {
    data: {
      url: `${FIXTURE_ORIGIN}/article?compact=${String(Date.now())}`,
      title,
      tags: ['dense'],
    },
  });
  expect(res.status()).toBe(201);
  await page.goto(`/library?q=${encodeURIComponent(`"${title}"`)}`);
  await expect(
    page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Compact' }),
  ).toHaveAttribute('aria-pressed', 'true');
  const row = page.getByRole('listitem').filter({ hasText: title });
  await expect(
    row.getByRole('link', { name: '#dense – show all bookmarks with this tag' }),
  ).toBeVisible();
  // Filters stay folded away until asked for.
  await expect(page.getByRole('region', { name: 'Filters' })).toBeHidden();

  // The frequent actions show on hover.
  await row.hover();
  await row.getByRole('button', { name: `Edit: ${title}` }).click();
  await expect(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeVisible();
  await page.keyboard.press('Escape');

  // Everything else is in the "…" menu, which works with the keyboard.
  const more = row.getByRole('button', { name: `More actions: ${title}` });
  await more.click();
  const menu = page.getByRole('menu', { name: `More actions: ${title}` });
  await expect(menu.getByRole('menuitem', { name: 'Edit' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: 'Add to cockpit …' })).toBeFocused();
  await expectNoA11yViolations(page);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(more).toBeFocused();

  await more.click();
  await menu.getByRole('menuitem', { name: 'Mark as read' }).click();
  await expect(page.getByText('Marked as read.')).toBeVisible();
  await more.click();
  await menu.getByRole('menuitem', { name: 'Pin' }).click();
  await expect(page.getByText('Pinned.')).toBeVisible();
  const saved = (await (
    await page.request.get(`/api/bookmarks/${((await res.json()) as { id: string }).id}`)
  ).json()) as {
    readState: string;
    pinned: boolean;
  };
  expect(saved).toMatchObject({ readState: 'read', pinned: true });
});

test('library tools live in one menu', async ({ page }) => {
  await page.goto('/library');
  const views = page.getByRole('navigation', { name: 'Library views' });
  await expect(views.getByRole('link')).toHaveText(['Library', 'Catalog', 'Trash']);
  await views.getByRole('button', { name: 'Tools' }).click();
  const tools = page.getByRole('menu', { name: 'Tools' });
  await expect(tools.getByRole('menuitem', { name: 'Duplicates' })).toBeFocused();
  await expectNoA11yViolations(page);
  await tools.getByRole('menuitem', { name: 'Tidy up' }).click();
  await expect(page).toHaveURL(/\/tidy$/);
});

test('a collection keeps its own layout, e.g. the moodboard', async ({ page }) => {
  const make = async (name: string) =>
    (
      (await (await page.request.post('/api/collections', { data: { name } })).json()) as {
        id: string;
      }
    ).id;
  const pictures = await make(`Pictures ${String(Date.now())}`);
  const other = await make(`Other ${String(Date.now())}`);
  await page.request.post('/api/bookmarks', {
    data: {
      url: `${FIXTURE_ORIGIN}/article?mood=1`,
      title: 'Mood Item',
      collectionIds: [pictures],
    },
  });

  await page.goto(`/library?collection=${pictures}`);
  const layout = page.getByRole('group', { name: 'Layout' });
  await layout.getByRole('button', { name: 'Moodboard' }).click();
  const list = page.getByRole('list', { name: 'Bookmarks' });
  await expect(list).toHaveClass(/columns-2/);
  await expect(list.getByRole('link', { name: /^Mood Item/ })).toBeVisible();
  await expectNoA11yViolations(page);

  // Another collection still uses the general layout; the first one keeps its moodboard.
  await page.goto(`/library?collection=${other}`);
  await expect(layout.getByRole('button', { name: 'Compact' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.goto(`/library?collection=${pictures}`);
  await expect(layout.getByRole('button', { name: 'Moodboard' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
