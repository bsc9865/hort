import {
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  openMoreOptions,
  test,
} from './fixtures.js';

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
});

test('rediscover: set a reminder, see it due in the cockpit, mark it done', async ({ page }) => {
  const title = 'Reminder target page';
  await page.request.post('/api/bookmarks', {
    data: { url: `${FIXTURE_ORIGIN}/article?remind=1`, title },
  });

  // Set a reminder for yesterday in the edit dialog: it is due right away.
  await page.goto(`/library?q=${encodeURIComponent(`"${title}"`)}`);
  await page.getByRole('button', { name: `Edit: ${title}` }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit bookmark' });
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const value = `${String(yesterday.getFullYear())}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
  await openMoreOptions(dialog);
  await dialog.getByLabel('Remind me on').fill(value);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page
      .getByRole('list', { name: 'Search results' })
      .getByRole('listitem')
      .filter({ hasText: title })
      .getByText('Reminder due'),
  ).toBeVisible();

  // The cockpit points to it.
  await page.goto('/');
  await page
    .getByRole('status')
    .filter({ hasText: /reminders? (is|are) due/ })
    .getByRole('link', { name: 'Show' })
    .click();
  await expect(page.getByRole('heading', { name: 'Rediscover', level: 1 })).toBeVisible();
  const due = page.getByRole('region', { name: 'Due reminders' });
  await expect(due.getByRole('link', { name: new RegExp(`^${title}`) })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Random finds' }).getByRole('listitem').first(),
  ).toBeVisible();
  await expectNoA11yViolations(page);

  await due.getByRole('button', { name: `Done: “${title}”` }).click();
  await expect(page.getByText('Reminder removed.')).toBeVisible();
  await expect(due.getByRole('link', { name: new RegExp(`^${title}`) })).toBeHidden();
});
