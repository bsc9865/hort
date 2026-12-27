import type { Page } from '@playwright/test';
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

const tree = (page: Page) => page.getByRole('navigation', { name: 'Collections' });
const list = (page: Page) => page.getByRole('list', { name: 'Bookmarks' });

test('create nested collections, assign a bookmark, browse, rename and delete', async ({
  page,
}) => {
  await page.goto('/library');

  // Create "Radio" and a sub-collection "Antennas".
  await page.getByRole('button', { name: 'New collection' }).click();
  let dialog = page.getByRole('dialog', { name: 'New collection' });
  await dialog.getByLabel('Name').fill('Radio');
  await dialog.getByLabel('Color').selectOption({ label: 'Blue' });
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name: 'Radio', level: 1 })).toBeVisible();
  await expect(tree(page).getByRole('link', { name: /^Radio/ })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(tree(page).getByRole('link', { name: 'All bookmarks' })).not.toHaveAttribute(
    'aria-current',
  );

  await page.getByRole('button', { name: 'New sub-collection' }).click();
  dialog = page.getByRole('dialog', { name: 'New collection' });
  await expect(dialog.getByLabel('Inside')).toHaveValue(/.+/);
  await dialog.getByLabel('Name').fill('Antennas');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name: 'Radio / Antennas', level: 1 })).toBeVisible();
  await expectNoA11yViolations(page);

  // Assign a new bookmark to the sub-collection with the keyboard.
  await page.getByRole('button', { name: 'Add bookmark' }).click();
  const add = page.getByRole('dialog', { name: 'Add bookmark' });
  await add.getByLabel('Address (URL)').fill(`${FIXTURE_ORIGIN}/article?collections=1`);
  await add.getByLabel('Title').fill('Dipole Guide');
  const picker = add.getByRole('combobox', { name: 'Collections' });
  await picker.fill('anten');
  await expect(add.getByRole('option', { name: /Radio \/ Antennas/ })).toBeVisible();
  await picker.press('ArrowDown');
  await picker.press('Enter');
  await expect(
    add.getByRole('list', { name: 'Selected collections' }).getByRole('listitem'),
  ).toHaveText([/Radio \/ Antennas/]);
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add).toBeHidden();

  // The parent shows bookmarks of its sub-collections, with totals in the tree.
  await tree(page)
    .getByRole('link', { name: /^Radio/ })
    .click();
  await expect(list(page).getByRole('link', { name: /^Dipole Guide/ })).toBeVisible();
  await expect(tree(page).getByRole('link', { name: /^Radio/ })).toContainText('1');

  // The chip in the list leads to the collection.
  await list(page).getByRole('link', { name: 'Radio / Antennas' }).click();
  await expect(page.getByRole('heading', { name: 'Radio / Antennas', level: 1 })).toBeVisible();

  // Collapse and expand with the keyboard.
  const toggle = tree(page).getByRole('button', { name: 'Collapse Radio' });
  await toggle.press('Enter');
  await expect(tree(page).getByRole('link', { name: /^Antennas/ })).toHaveCount(0);
  await tree(page).getByRole('button', { name: 'Expand Radio' }).press('Enter');
  await expect(tree(page).getByRole('link', { name: /^Antennas/ })).toBeVisible();

  // Rename and move to the top level.
  await page.getByRole('button', { name: 'Edit collection' }).click();
  dialog = page.getByRole('dialog', { name: 'Edit collection' });
  await dialog.getByLabel('Name').fill('Aerials');
  // A symbol from the choice; it shows before the name in the tree.
  await dialog.getByText('📻', { exact: true }).click();
  await expect(dialog.getByLabel('📻')).toBeChecked();
  await dialog.getByRole('combobox', { name: 'Inside' }).click();
  await dialog.getByRole('option', { name: '(top level)', exact: true }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Aerials', level: 1 })).toBeVisible();
  await expect(tree(page).getByRole('link', { name: /^Aerials/ })).toContainText('📻');

  // Delete (in the collection's "…" menu): the bookmark stays in the library.
  await page.getByRole('button', { name: 'Collection actions: Aerials' }).click();
  await page.getByRole('menuitem', { name: 'Delete collection' }).click();
  dialog = page.getByRole('dialog', { name: 'Delete collection' });
  await expect(dialog.getByRole('alert')).toContainText(
    'Delete “Aerials” and its sub-collections?',
  );
  await expect(dialog.getByLabel('Keep the bookmarks – they stay in your library.')).toBeChecked();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Collection deleted.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
  await expect(tree(page).getByRole('link', { name: /^Aerials/ })).toHaveCount(0);
  await expect(list(page).getByRole('link', { name: /^Dipole Guide/ })).toBeVisible();
});

test('an empty collection explains its e-book and asks a plain question when deleted', async ({
  page,
  consoleGuard,
}) => {
  const created = await page.request.post('/api/collections', {
    data: { name: `Empty ${String(Date.now())}` },
  });
  const { id, name } = (await created.json()) as { id: string; name: string };
  await page.goto(`/library?collection=${id}`);
  await expect(page.getByText(/^This collection is empty\./)).toBeVisible();
  await page.getByRole('button', { name: `Collection actions: ${name}` }).click();
  // No reader views: the API answers 404, the app explains it.
  consoleGuard.allow(/status of 404/);
  await page.getByRole('menuitem', { name: 'E-book (EPUB)' }).click();
  await expect(
    page.getByText(/^None of the bookmarks in this collection has a reader view yet/),
  ).toBeVisible();
  await page.getByRole('button', { name: `Collection actions: ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Delete collection' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete collection' });
  await expect(dialog.getByText(`Delete “${name}”?`)).toBeVisible();
  await expect(dialog.getByRole('radio')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Collection deleted.')).toBeVisible();
});

test('deleting a collection can move its bookmarks to the trash', async ({ page }) => {
  const created = await page.request.post('/api/collections', { data: { name: 'Old Projects' } });
  const { id } = (await created.json()) as { id: string };
  await page.request.post('/api/bookmarks', {
    data: {
      url: `${FIXTURE_ORIGIN}/article?old-project=1`,
      title: 'Old Plan',
      collectionIds: [id],
    },
  });

  await page.goto(`/library?collection=${id}`);
  await page.getByRole('button', { name: /^Collection actions:/ }).click();
  await page.getByRole('menuitem', { name: 'Delete collection' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete collection' });
  await dialog
    .getByLabel('Delete the bookmarks too – they go to the trash, where you can restore them.')
    .check();
  await expectNoA11yViolations(page);
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Collection deleted. 1 bookmark moved to the trash.')).toBeVisible();
  await expect(tree(page).getByRole('link', { name: /^Old Projects/ })).toHaveCount(0);

  await page.goto('/library?view=trash');
  await expect(list(page).getByText('Old Plan')).toBeVisible();
});

test('merge a collection into another and sort the tree by name', async ({ page }) => {
  const make = async (name: string) =>
    (
      (await (await page.request.post('/api/collections', { data: { name } })).json()) as {
        id: string;
      }
    ).id;
  const zulu = await make('Zulu Imports');
  await make('Mike Links');
  await page.request.post('/api/bookmarks', {
    data: { url: `${FIXTURE_ORIGIN}/article?merge=1`, title: 'Merged Item', collectionIds: [zulu] },
  });

  await page.goto(`/library?collection=${zulu}`);
  // Merging lives in the collection's "…" menu (review 3, N-M4).
  await page.getByRole('button', { name: 'Collection actions: Zulu Imports' }).click();
  await page.getByRole('menuitem', { name: 'Merge with another collection…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Merge “Zulu Imports”' });
  await dialog.getByRole('combobox', { name: 'Merge with another collection' }).fill('mike');
  await dialog.getByRole('option', { name: 'Mike Links', exact: true }).click();
  await dialog.getByRole('button', { name: 'Merge…' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Merge “Zulu Imports” into “Mike Links”?');
  await dialog.getByRole('button', { name: 'Merge', exact: true }).click();
  await expect(page.getByText('“Zulu Imports” is now part of “Mike Links”.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Mike Links', level: 1 })).toBeVisible();
  await expect(list(page).getByRole('link', { name: /^Merged Item/ })).toBeVisible();
  await expect(tree(page).getByRole('link', { name: /^Zulu Imports/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'More actions for collections' }).click();
  await page.getByRole('menuitem', { name: 'Sort by name' }).click();
  await expect(page.getByText('Collections sorted by name.')).toBeVisible();
  const names = await tree(page).getByRole('link').allTextContents();
  const collections = names.slice(1).map((name) => name.replace(/\d+$/, '').trim());
  expect(collections).toEqual(
    [...collections].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })),
  );
});

test('collections move by drag and drop and with Alt + arrow keys', async ({ page }) => {
  const stamp = String(Date.now()).slice(-6);
  const make = async (name: string) =>
    (
      (await (await page.request.post('/api/collections', { data: { name } })).json()) as {
        id: string;
      }
    ).id;
  // A long tree, as in daily use (the sidebar scrolls).
  for (let i = 0; i < 40; i++) await make(`Dnd filler ${stamp} ${String(i)}`);
  const a = await make(`Dnd A ${stamp}`);
  const b = await make(`Dnd B ${stamp}`);
  const parentOf = async (id: string) =>
    (
      (await (await page.request.get('/api/collections')).json()) as {
        items: { id: string; parentId: string | null }[];
      }
    ).items.find((c) => c.id === id)?.parentId;

  await page.goto('/library');
  const from = tree(page).getByRole('link', { name: new RegExp(`^Dnd B ${stamp}`) });
  const to = tree(page).getByRole('link', { name: new RegExp(`^Dnd A ${stamp}`) });
  // Dragging B onto the middle of A puts it inside A. Both are the newest top-level collections,
  // next to each other at the end of a possibly long list: bring them into view first.
  // Centred, so dragging does not start the tree's automatic scrolling at its edges.
  await to.evaluate((link) => {
    link.scrollIntoView({ block: 'center' });
  });
  await expect(from).toBeInViewport();
  const start = await from.boundingBox();
  const end = await to.boundingBox();
  if (!start || !end) throw new Error('tree rows not laid out');
  await page.mouse.move(start.x + 20, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + 30, start.y + start.height / 2 + 10, { steps: 5 });
  await page.mouse.move(end.x + 30, end.y + end.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(page.getByText(`Moved “Dnd B ${stamp}”.`)).toBeVisible();
  await expect.poll(() => parentOf(b)).toBe(a);

  // Alt + Left takes it out again, keeping the focus on it.
  await from.focus();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect.poll(() => parentOf(b)).toBeNull();
  await expect(from).toBeFocused();
  await expectNoA11yViolations(page);
});

test('bookmarks are dragged from the list onto a collection (ADR 0100)', async ({ page }) => {
  const stamp = String(Date.now()).slice(-6);
  const make = async (name: string) =>
    (
      (await (await page.request.post('/api/collections', { data: { name } })).json()) as {
        id: string;
      }
    ).id;
  const from = await make(`Drop from ${stamp}`);
  const to = await make(`Drop to ${stamp}`);
  const title = `Dragged article ${stamp}`;
  const bookmark = (
    (await (
      await page.request.post('/api/bookmarks', {
        data: { url: `${FIXTURE_ORIGIN}/article?drag=${stamp}`, title, collectionIds: [from] },
      })
    ).json()) as { id: string }
  ).id;
  const collectionsOf = async () =>
    (
      (await (await page.request.get(`/api/bookmarks/${bookmark}`)).json()) as {
        collections: { id: string }[];
      }
    ).collections
      .map((c) => c.id)
      .sort();

  await page.goto(`/library?collection=${from}`);
  const titleLink = () => list(page).locator(`a[data-bookmark-title]`, { hasText: title });
  const target = tree(page).getByRole('link', { name: new RegExp(`^Drop to ${stamp}`) });
  await titleLink().dragTo(target);
  await expect(page.getByText(`Moved 1 bookmark to “Drop to ${stamp}”.`)).toBeVisible();
  await expect.poll(collectionsOf).toEqual([to]);
  await expect(titleLink()).toBeHidden();

  // Undo puts it back where it was.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(collectionsOf).toEqual([from]);
  await expect(titleLink()).toBeVisible();

  // The grip at the start of the row drags it too (grabbing elsewhere selects text).
  const entry = list(page).locator('[data-bookmark-id]', { hasText: title });
  await entry.hover();
  await entry.locator('[data-drag-handle]').dragTo(target);
  await expect.poll(collectionsOf).toEqual([to]);
});

test('a collection symbol is found by name, in categories or typed in (ADR 0105)', async ({
  page,
}) => {
  await page.goto('/library');
  await page.getByRole('button', { name: 'New collection' }).click();
  const dialog = page.getByRole('dialog', { name: 'New collection' });
  await dialog.getByLabel('Name').fill('Dogs');
  const symbol = dialog.getByRole('group', { name: 'Symbol' });
  await symbol.getByRole('searchbox', { name: 'Search symbols' }).fill('dog');
  await expect(symbol.getByText(/\d+ found/)).toBeVisible();
  // People click the emoji; the radio button inside its label is only for assistive technology.
  const choose = (name: string) =>
    symbol.locator('label', { has: page.getByRole('radio', { name, exact: true }) }).click();
  await choose('🐕 dog');
  await expect(symbol.getByRole('radio', { name: '🐕 dog', exact: true })).toBeChecked();
  await expect(symbol.getByText('Chosen: 🐕 dog')).toBeVisible();
  await expectNoA11yViolations(page);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(tree(page).getByRole('link', { name: /Dogs/ })).toContainText('🐕');

  // Flags count as one symbol, too; the categories list everything.
  await page.getByRole('button', { name: 'New collection' }).click();
  await dialog.getByLabel('Name').fill('Italy');
  await symbol.getByLabel('Category').selectOption({ label: 'Flags' });
  await choose('🇮🇹 flag: Italy');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(tree(page).getByRole('link', { name: /Italy/ })).toContainText('🇮🇹');
});
