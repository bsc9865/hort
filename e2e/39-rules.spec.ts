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

test('rules: create with preview, run now with undo, apply on save, delete', async ({ page }) => {
  const save = async (marker: string) =>
    (await (
      await page.request.post('/api/bookmarks', {
        data: { url: `${FIXTURE_ORIGIN}/article?rule-e2e=${marker}`, title: `Rule ${marker}` },
      })
    ).json()) as { id: string };
  await save('one');
  await save('two');

  await page.goto('/library');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name: 'Rules', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Rules', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'New rule' }).click();
  const dialog = page.getByRole('dialog', { name: 'New rule' });
  await dialog.getByLabel('Name').fill('E2E rule');
  await dialog.getByLabel('Condition (search)').fill('url:rule-e2e=');
  await expect(dialog.getByText('Matches 2 bookmarks right now:')).toBeVisible();
  await dialog.getByLabel('Tags for action 1').fill('e2e-rule');
  await dialog.getByRole('button', { name: '+ Add action' }).click();
  await dialog.getByLabel('Action 2', { exact: true }).selectOption({ label: 'Pin' });
  await expectNoA11yViolations(page);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText('Rule created.')).toBeVisible();

  const rule = page.getByRole('list', { name: 'Rules' }).getByRole('listitem').filter({
    hasText: 'E2E rule',
  });
  await expect(rule.getByText('Add tags: #e2e-rule')).toBeVisible();
  await expect(rule.getByText('Never run yet')).toBeVisible();
  await expectNoA11yViolations(page);

  // Run now changes both, and can be undone.
  await page.getByRole('button', { name: 'Run now: E2E rule' }).click();
  await expect(page.getByText('“E2E rule” changed 2 bookmarks.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Undone: 2 bookmarks restored.')).toBeVisible();
  await page.goto(`/library?q=${encodeURIComponent('tag:e2e-rule')}`);
  await expect(page.getByRole('link', { name: /^Rule one/ })).toBeHidden();

  // A new matching bookmark gets the actions once its page was loaded.
  const fresh = await save('three');
  await expect
    .poll(
      async () =>
        (
          (await (await page.request.get(`/api/bookmarks/${fresh.id}`)).json()) as {
            tags: string[];
          }
        ).tags,
      { timeout: 15_000 },
    )
    .toEqual(['e2e-rule']);

  // Delete the rule; the change it made stays.
  await page.goto('/rules');
  await page.getByRole('button', { name: 'Edit E2E rule' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit rule' });
  await edit.getByRole('button', { name: 'Delete…' }).click();
  await edit.getByRole('button', { name: 'Yes, delete' }).click();
  await expect(page.getByText('Rule “E2E rule” deleted.')).toBeVisible();
  await expect(page.getByText('No rules yet.')).toBeVisible();
});
