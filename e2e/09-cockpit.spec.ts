import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { APIRequestContext, Page } from '@playwright/test';
import {
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  test,
} from './fixtures.js';

const EXPORT_FILE = fileURLToPath(new URL('./files/bookmarks-export.html', import.meta.url));

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
});

async function importFile(request: APIRequestContext, name: string, buffer: Buffer) {
  const res = await request.post('/api/imports', {
    multipart: { file: { name, mimeType: 'text/html', buffer } },
  });
  expect(res.status()).toBe(200);
}

async function collectionId(request: APIRequestContext, name: string): Promise<string> {
  const { items } = (await (await request.get('/api/collections')).json()) as {
    items: { id: string; name: string; parentId: string | null }[];
  };
  const found = items.find((c) => c.name === name && c.parentId === null);
  if (!found) throw new Error(`collection ${name} not found`);
  return found.id;
}

async function newTab(page: Page, name: string, columns = '3') {
  await page.getByRole('button', { name: 'New tab' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New tab' });
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('Columns').selectOption(columns);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('tab', { name, selected: true })).toBeVisible();
  // The dialog returns focus to its trigger in the next task; wait so it cannot race later steps.
  await expect(page.getByRole('button', { name: 'New tab' }).first()).toBeFocused();
}

async function newGroup(page: Page, name: string, column = '1') {
  await page.getByRole('button', { name: 'New group' }).click();
  const dialog = page.getByRole('dialog', { name: 'New group' });
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('Column').selectOption(column);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
}

test('build a cockpit from imported collections', async ({ page }) => {
  const { request } = page;
  await importFile(request, 'export.html', readFileSync(EXPORT_FILE));
  await page.reload(); // collections were imported behind the page's back
  // The cockpit may already contain tabs from other tests; the API creates them as well.
  const tabs = (await (await request.get('/api/dashboard')).json()) as { tabs: unknown[] };
  if (tabs.tabs.length === 0) {
    await page.getByRole('button', { name: 'Create from collections' }).click();
    const dialog = page.getByRole('dialog', { name: 'Create cockpit from collections' });
    await expect(dialog.getByRole('checkbox', { name: /Import Work/ })).toBeChecked();
    await dialog.getByRole('checkbox', { name: /Import Reading/ }).uncheck();
    await dialog.getByRole('button', { name: 'Create tabs' }).click();
    // Other tests may have imported more collections (all are preselected but "Import Reading").
    await expect(
      page.getByText(/^Created \d+ tabs? with \d+ groups? and \d+ links?\.$/),
    ).toBeVisible();
    await page.getByRole('tab', { name: 'Import Work' }).last().click();
  } else {
    await request.post('/api/dashboard/from-collections', {
      data: { collectionIds: [await collectionId(request, 'Import Work')] },
    });
    await page.reload();
    await page.getByRole('tab', { name: 'Import Work' }).last().click();
  }
  const group = page.getByRole('region', { name: 'Daily Tools' }).last();
  await expect(group.getByRole('link', { name: /Imported Mail/ })).toBeVisible();
  await expect(group.getByRole('link', { name: /Imported Calendar/ })).toBeVisible();
});

test('create tabs, groups and links', async ({ page }) => {
  await newTab(page, 'E2E Work', '2');
  await expect(page).toHaveURL(/\?tab=/);
  await newGroup(page, 'Daily', '2');

  const group = page.getByRole('region', { name: 'Daily' });
  await expect(group).toContainText('No links yet.');
  await group.getByRole('button', { name: 'Add link: Daily' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add link to Daily' });
  await dialog.getByLabel('Address or name').fill(`${FIXTURE_ORIGIN}/recipe?cockpit=1`);
  await expect(dialog.getByLabel('Title')).toHaveValue('Pancake Recipe');
  await dialog.getByRole('button', { name: 'Add link' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Link added.')).toBeVisible();

  const link = group.getByRole('link', { name: /Pancake Recipe/ });
  await expect(link).toHaveAttribute('href', `${FIXTURE_ORIGIN}/recipe?cockpit=1`);
  await expect(link).toHaveAttribute('target', '_blank');

  // The selected tab survives a reload (it is in the URL).
  await page.reload();
  await expect(page.getByRole('tab', { name: 'E2E Work', selected: true })).toBeVisible();
});

test('edit a group: color, link color and removing a link', async ({ page }) => {
  await newTab(page, 'E2E Edit');
  await newGroup(page, 'Tools');
  const group = page.getByRole('region', { name: 'Tools' });
  await group.getByRole('button', { name: 'Add link: Tools' }).click();
  const add = page.getByRole('dialog', { name: 'Add link to Tools' });
  await add.getByLabel('Address or name').fill(`${FIXTURE_ORIGIN}/article?cockpit=edit`);
  await add.getByLabel('Title').fill('Tool Link');
  await add.getByRole('button', { name: 'Add link' }).click();
  await expect(group.getByRole('link', { name: /Tool Link/ })).toBeVisible();

  await page.getByRole('button', { name: 'Edit: group Tools' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit group' });
  await dialog.getByLabel('Green').check();
  await dialog.getByLabel('Color of Tool Link').selectOption('red');
  await expect(dialog.getByLabel('Color of Tool Link')).toHaveValue('red');
  await dialog.getByRole('button', { name: 'Remove Tool Link from this group' }).click();
  await expect(page.getByText('Link removed from the group.')).toBeVisible();
  await expect(dialog.getByLabel('Color of Tool Link')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(group).toContainText('No links yet.');
});

test('switch tabs with the keyboard and delete a tab', async ({ page }) => {
  await newTab(page, 'Key One');
  await newTab(page, 'Key Two');

  const two = page.getByRole('tab', { name: 'Key Two' });
  await two.focus();
  await page.keyboard.press('ArrowLeft');
  const one = page.getByRole('tab', { name: 'Key One' });
  await expect(one).toBeFocused();
  await expect(one).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: 'Key One' })).toBeVisible();
  // Only the selected tab is in the tab order.
  await expect(two).toHaveAttribute('tabindex', '-1');

  await page.keyboard.press('End');
  await expect(page.getByRole('tab').last()).toBeFocused();

  await page.getByRole('tab', { name: 'Key Two' }).click();
  await page.getByRole('button', { name: 'Edit tab: Key Two' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit tab' });
  await dialog.getByRole('button', { name: 'Delete…' }).click();
  await expect(dialog.getByRole('alert')).toContainText('The bookmarks stay in your library.');
  await dialog.getByRole('button', { name: 'Yes, delete' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('tab', { name: 'Key Two' })).toHaveCount(0);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`cockpit has no accessibility violations (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await newTab(page, `A11y ${colorScheme}`);
    await newGroup(page, 'Checked');
    await expectNoA11yViolations(page);
    await page.getByRole('button', { name: 'Edit: group Checked' }).click();
    await expect(page.getByRole('dialog', { name: 'Edit group' })).toBeVisible();
    await expectNoA11yViolations(page);
  });
}

test('performance budget: a tab with 500 links renders in under 1 s', async ({ page }) => {
  const { request } = page;
  const links: string[] = [];
  for (let g = 0; g < 25; g++) {
    links.push(`<DT><H3>Perf Group ${String(g)}</H3><DL><p>`);
    for (let i = 0; i < 20; i++) {
      const n = g * 20 + i;
      links.push(
        `<DT><A HREF="${FIXTURE_ORIGIN}/article?perf=${String(n)}">Perf link ${String(n)}</A>`,
      );
    }
    links.push('</DL><p>');
  }
  const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<DL><p><DT><H3>Perf Tab</H3><DL><p>${links.join('\n')}</DL><p></DL><p>`;
  await importFile(request, 'perf.html', Buffer.from(html));
  const res = await request.post('/api/dashboard/from-collections', {
    data: { collectionIds: [await collectionId(request, 'Perf Tab')] },
  });
  const { firstTabId } = (await res.json()) as { firstTabId: string };

  await page.goto(`/?tab=${firstTabId}`);
  await page.waitForFunction(
    () => document.querySelectorAll('[data-dashboard-link]').length >= 500,
  );
  // Milliseconds since navigation start, measured in the page itself.
  const elapsed = await page.evaluate(() => performance.now());
  console.info(`Cockpit with 500 links rendered after ${String(Math.round(elapsed))} ms`);
  expect(elapsed).toBeLessThan(1000);
});

test('simple folders become one tab with a group each', async ({ page }) => {
  const stamp = String(Date.now());
  const flat = `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>
<DT><H3>Flat News ${stamp}</H3><DL><p><DT><A HREF="${FIXTURE_ORIGIN}/article?flat=news${stamp}">Flat News Link</A></DL><p>
<DT><H3>Flat Shop ${stamp}</H3><DL><p><DT><A HREF="${FIXTURE_ORIGIN}/article?flat=shop${stamp}">Flat Shop Link</A></DL><p>
</DL><p>`;
  await importFile(page.request, 'flat.html', Buffer.from(flat));
  // The command palette (and the import's next steps) open the dialog with ?create=.
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Cockpit', level: 1 })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Command' }).fill('create cockpit from');
  await page.getByRole('option', { name: 'Create cockpit from collections' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create cockpit from collections' });
  for (const box of await dialog.getByRole('checkbox').all()) await box.uncheck();
  await dialog.getByRole('checkbox', { name: new RegExp(`Flat News ${stamp}`) }).check();
  await dialog.getByRole('checkbox', { name: new RegExp(`Flat Shop ${stamp}`) }).check();
  await dialog.getByRole('radio', { name: /One tab, each collection a group/ }).check();
  await dialog.getByLabel('Name of the tab').fill(`Flat ${stamp}`);
  await expectNoA11yViolations(page);
  await dialog.getByRole('button', { name: 'Create tab' }).click();
  await expect(page.getByText('Created 1 tab with 2 groups and 2 links.')).toBeVisible();
  await page.getByRole('tab', { name: `Flat ${stamp}` }).click();
  await expect(page.getByRole('region', { name: `Flat News ${stamp}` })).toBeVisible();
  await expect(page.getByRole('region', { name: `Flat Shop ${stamp}` })).toBeVisible();
});

test('a link has its own menu, and saved bookmarks can be added by name', async ({ page }) => {
  await page.request.post('/api/bookmarks', {
    data: { url: `${FIXTURE_ORIGIN}/article?cockpit=menu`, title: 'Menu Article' },
  });
  await page.request.post('/api/bookmarks', {
    data: { url: `${FIXTURE_ORIGIN}/recipe?cockpit=menu`, title: 'Second Link' },
  });
  await newTab(page, 'E2E Menu');
  await newGroup(page, 'Reading');
  await newGroup(page, 'Later', '2');
  const reading = page.getByRole('region', { name: 'Reading' });
  const later = page.getByRole('region', { name: 'Later' });

  // Typing a name offers saved bookmarks; Enter takes the best match.
  await reading.getByRole('button', { name: 'Add link: Reading' }).click();
  const add = page.getByRole('dialog', { name: 'Add link to Reading' });
  await add.getByLabel('Address or name').fill('Menu Artic');
  const saved = add.getByRole('region', { name: 'From your library' });
  await expect(saved.getByRole('button', { name: /Menu Article/ })).toBeVisible();
  await expectNoA11yViolations(page);
  await add.getByLabel('Address or name').press('Enter');
  await expect(add).toBeHidden();
  await expect(reading.getByRole('link', { name: /Menu Article/ })).toBeVisible();

  // The link's menu moves it without the group dialog …
  await reading.getByRole('button', { name: 'Actions for “Menu Article”' }).click();
  await page.getByRole('menuitem', { name: 'Move to another group…' }).click();
  const move = page.getByRole('dialog', { name: 'Move “Menu Article”' });
  await move.getByLabel('To the group').selectOption({ label: 'Later' });
  await move.getByRole('button', { name: 'Move' }).click();
  await expect(later.getByRole('link', { name: /Menu Article/ })).toBeVisible();
  await later.getByRole('button', { name: 'Add link: Later' }).click();
  const addSecond = page.getByRole('dialog', { name: 'Add link to Later' });
  await addSecond.getByLabel('Address or name').fill('Second Link');
  await expect(addSecond.getByRole('button', { name: /Second Link/ })).toBeVisible();
  await addSecond.getByLabel('Address or name').press('Enter');
  await expect(later.getByRole('link', { name: /Second Link/ })).toBeVisible();

  // … and removes it from the cockpit, with Undo (back to its old place); the bookmark stays
  // in the library.
  await later.getByRole('button', { name: 'Actions for “Menu Article”' }).click();
  await page.getByRole('menuitem', { name: 'Remove from the cockpit' }).click();
  await expect(later.getByRole('link', { name: /Menu Article/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(later.getByRole('link', { name: /Menu Article|Second Link/ })).toHaveText([
    /Menu Article/,
    /Second Link/,
  ]);

  await later.getByRole('button', { name: 'Actions for “Menu Article”' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit bookmark' });
  await edit.getByLabel('Title').fill('Menu Article (edited)');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(later.getByRole('link', { name: /Menu Article \(edited\)/ })).toBeVisible();
});
