import {
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  test,
} from './fixtures.js';

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
});

test('bulk actions tag, move and trash several bookmarks, with undo', async ({ page }) => {
  const box = (await (
    await page.request.post('/api/collections', { data: { name: 'Bulk Box' } })
  ).json()) as { id: string };
  const target = (await (
    await page.request.post('/api/collections', { data: { name: 'Bulk Target' } })
  ).json()) as { id: string };
  for (const name of ['Alpha', 'Bravo', 'Charlie']) {
    await page.request.post('/api/bookmarks', {
      data: {
        url: `${FIXTURE_ORIGIN}/article?bulk=${name}`,
        title: `Bulk ${name}`,
        collectionIds: [box.id],
      },
    });
  }

  await page.goto(`/library?collection=${box.id}`);
  const list = page.getByRole('list', { name: 'Bookmarks' });
  // Items contain lists of their own (tags, collections), so count the bookmarks themselves.
  const items = list.locator('[data-bookmark-id]');
  await expect(items).toHaveCount(3);
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  const bar = page.getByRole('region', { name: 'Bulk actions' });
  await expect(bar.getByText('0 selected')).toBeVisible();

  // Newest first: Charlie, Bravo, Alpha. Shift+click selects the range.
  await page.getByRole('checkbox', { name: 'Select: Bulk Charlie' }).check();
  await page.getByRole('checkbox', { name: 'Select: Bulk Alpha' }).click({ modifiers: ['Shift'] });
  await expect(bar.getByText('3 selected')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Select: Bulk Bravo' })).toBeChecked();
  await expectNoA11yViolations(page);

  // Tags for all three.
  await bar.getByRole('button', { name: 'Tags…' }).click();
  const tagsDialog = page.getByRole('dialog', { name: 'Tags of 3 bookmarks' });
  const tagInput = tagsDialog.getByRole('combobox', { name: 'Tags' });
  await tagInput.fill('bulkdone');
  await tagInput.press('Enter');
  await expectNoA11yViolations(page);
  await tagsDialog.getByRole('button', { name: 'Apply' }).click();
  await expect(tagsDialog).toBeHidden();
  await expect(page.getByText('Tags added to 3 bookmarks.')).toBeVisible();
  await expect(list.getByRole('link', { name: /#bulkdone/ })).toHaveCount(3);
  await expect(bar.getByText('0 selected')).toBeVisible();

  // Move two into the target collection: they leave this collection's listing.
  await page.getByRole('checkbox', { name: 'Select: Bulk Alpha' }).check();
  await page.getByRole('checkbox', { name: 'Select: Bulk Bravo' }).check();
  await bar.getByRole('button', { name: 'Collection…' }).click();
  const moveDialog = page.getByRole('dialog', { name: 'Collection for 2 bookmarks' });
  // Typing finds it among many collections.
  await moveDialog.getByRole('combobox', { name: 'Collection', exact: true }).fill('bulk targ');
  await moveDialog.getByRole('option', { name: 'Bulk Target', exact: true }).click();
  await moveDialog.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByText('2 bookmarks moved.')).toBeVisible();
  await expect(items).toHaveCount(1);

  // Undo puts them back.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Undone: 2 bookmarks restored.')).toBeVisible();
  await expect(items).toHaveCount(3);
  const inTarget = (await (
    await page.request.get(`/api/bookmarks?collectionId=${target.id}`)
  ).json()) as { total: number };
  expect(inTarget.total).toBe(0);

  // Trash all, then restore and finally delete for good from the trash.
  await bar.getByRole('button', { name: 'Select all (3)' }).click();
  await bar.getByRole('button', { name: 'Move to trash' }).click();
  await expect(page.getByText('3 bookmarks moved to the trash.')).toBeVisible();
  await expect(page.getByText(/^This collection is empty\./)).toBeVisible();

  await page.goto(`/library?collection=${box.id}&view=trash`);
  await expect(items).toHaveCount(3);
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Select: Bulk Charlie' }).check();
  await bar.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('1 bookmark restored.')).toBeVisible();
  await expect(items).toHaveCount(2);

  await bar.getByRole('button', { name: 'Select all (2)' }).click();
  await bar.getByRole('button', { name: 'Delete for good' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete 2 bookmarks for good?' });
  await expect(confirm.getByText('This cannot be undone.')).toBeVisible();
  await confirm.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page.getByText('2 bookmarks deleted for good.')).toBeVisible();
  await expect(items).toHaveCount(0);

  await bar.getByRole('button', { name: 'Done' }).click();
  await expect(bar).toBeHidden();
});

test('bulk actions set the read state and place bookmarks in the cockpit, with undo', async ({
  page,
}) => {
  const box = (await (
    await page.request.post('/api/collections', { data: { name: 'Bulk Reading' } })
  ).json()) as { id: string };
  const ids: string[] = [];
  for (const name of ['Delta', 'Echo']) {
    const saved = (await (
      await page.request.post('/api/bookmarks', {
        data: {
          url: `${FIXTURE_ORIGIN}/article?bulkread=${name}`,
          title: `Bulk ${name}`,
          collectionIds: [box.id],
        },
      })
    ).json()) as { id: string };
    ids.push(saved.id);
  }
  const tab = (await (
    await page.request.post('/api/dashboard/tabs', { data: { name: 'Bulk Tab' } })
  ).json()) as { id: string };
  const group = (await (
    await page.request.post('/api/dashboard/groups', {
      data: { tabId: tab.id, name: 'Bulk Group' },
    })
  ).json()) as { id: string };
  const readStates = async () =>
    Promise.all(
      ids.map(async (id) => {
        const b = (await (await page.request.get(`/api/bookmarks/${id}`)).json()) as {
          readState: string;
        };
        return b.readState;
      }),
    );
  const groupLinks = async () => {
    const dashboard = (await (await page.request.get('/api/dashboard')).json()) as {
      tabs: { groups: { id: string; items: { bookmark: { title: string } }[] }[] }[];
    };
    return dashboard.tabs
      .flatMap((t) => t.groups)
      .find((g) => g.id === group.id)
      ?.items.map((item) => item.bookmark.title);
  };

  await page.goto(`/library?collection=${box.id}`);
  await expect(page.locator('[data-bookmark-id]')).toHaveCount(2);
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  const bar = page.getByRole('region', { name: 'Bulk actions' });

  // Mark both as read, then undo.
  await bar.getByRole('button', { name: 'Select all (2)' }).click();
  await bar.getByRole('button', { name: 'Read state…' }).click();
  const readDialog = page.getByRole('dialog', { name: 'Read state of 2 bookmarks' });
  await expect(readDialog.getByRole('radio', { name: 'Read', exact: true })).toBeChecked();
  await expectNoA11yViolations(page);
  await readDialog.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByText('Read state of 2 bookmarks changed.')).toBeVisible();
  expect(await readStates()).toEqual(['read', 'read']);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Undone: 2 bookmarks restored.')).toBeVisible();
  expect(await readStates()).toEqual(['unread', 'unread']);

  // Place both in a cockpit group, then undo.
  await bar.getByRole('button', { name: 'Select all (2)' }).click();
  await bar.getByRole('button', { name: 'To cockpit…' }).click();
  const cockpitDialog = page.getByRole('dialog', { name: 'Place 2 bookmarks in the cockpit' });
  await cockpitDialog.getByLabel('Group').selectOption({ label: 'Bulk Group' });
  await expectNoA11yViolations(page);
  await cockpitDialog.getByRole('button', { name: 'Add' }).click();
  await expect(cockpitDialog).toBeHidden();
  await expect(page.getByText('2 bookmarks placed in the cockpit.')).toBeVisible();
  expect((await groupLinks())?.toSorted()).toEqual(['Bulk Delta', 'Bulk Echo']);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Undone: 2 bookmarks restored.')).toBeVisible();
  expect(await groupLinks()).toEqual([]);
});

test('"select all" reaches beyond the loaded page', async ({ page }) => {
  const stamp = String(Date.now());
  const box = (await (
    await page.request.post('/api/collections', { data: { name: `Many ${stamp}` } })
  ).json()) as { id: string };
  // More than one page (50).
  await Promise.all(
    Array.from({ length: 60 }, (_, i) =>
      page.request.post('/api/bookmarks', {
        data: {
          url: `${FIXTURE_ORIGIN}/article?many=${stamp}-${String(i)}`,
          title: `Many ${String(i)}`,
          collectionIds: [box.id],
        },
      }),
    ),
  );
  await page.goto(`/library?collection=${box.id}`);
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  const bar = page.getByRole('region', { name: 'Bulk actions' });
  await bar.getByRole('button', { name: 'Select all (50)' }).click();
  await expect(bar.getByRole('status')).toHaveText('50 selected');
  await bar.getByRole('button', { name: 'Select all 60 in this view' }).click();
  await expect(bar.getByRole('status')).toHaveText('60 selected');
  await expect(bar.getByRole('button', { name: /in this view/ })).toBeHidden();
});
