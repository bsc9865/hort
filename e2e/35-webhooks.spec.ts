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
  await page.getByRole('link', { name: 'Settings' }).click();
});

interface Logged {
  event: string;
  signature: string;
  body: string;
}

test('create a webhook, see the secret once, test it and receive bookmark events', async ({
  page,
}) => {
  const section = page.getByRole('region', { name: 'Webhooks' });
  await section.getByRole('button', { name: 'New webhook' }).click();
  const form = section.getByRole('form', { name: 'New webhook' });
  await form.getByLabel('Name').fill('E2E receiver');
  await form.getByLabel('Address (URL)').fill(`${FIXTURE_ORIGIN}/webhook`);
  await form.getByRole('checkbox', { name: /Bookmark changed/ }).uncheck();
  await expectNoA11yViolations(page);
  await form.getByRole('button', { name: 'Create webhook' }).click();

  await expect(section.getByText('Signing secret for “E2E receiver”')).toBeVisible();
  await expect(section.getByTestId('webhook-secret')).toHaveText(/^whsec_/);
  await section.getByRole('button', { name: 'Done' }).click();
  await expect(section.getByTestId('webhook-secret')).toHaveCount(0);
  const item = section.locator('[data-webhook="E2E receiver"]');
  await expect(item).toContainText('Bookmark saved, Bookmark deleted for good');

  await item.getByRole('button', { name: 'Send test event to E2E receiver' }).click();
  const log = item.getByRole('table', { name: 'Recent deliveries of E2E receiver' });
  await expect(log.getByRole('row').nth(1)).toContainText('ping', { timeout: 15_000 });
  await expect(log.getByRole('row').nth(1)).toContainText('delivered', { timeout: 15_000 });
  await expectNoA11yViolations(page);

  // A saved bookmark reaches the receiver, signed.
  await page.request.post('/api/bookmarks', {
    data: { url: `${FIXTURE_ORIGIN}/article?webhook=1`, title: 'Webhook bookmark' },
  });
  await expect
    .poll(
      async () =>
        ((await (await page.request.get(`${FIXTURE_ORIGIN}/webhook-log`)).json()) as Logged[]).map(
          (entry) => entry.event,
        ),
      { timeout: 15_000 },
    )
    .toContain('bookmark.created');
  const received = (await (
    await page.request.get(`${FIXTURE_ORIGIN}/webhook-log`)
  ).json()) as Logged[];
  const created = received.find((entry) => entry.event === 'bookmark.created');
  expect(created?.signature).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
  expect(JSON.parse(created?.body ?? '{}')).toMatchObject({
    event: 'bookmark.created',
    data: { bookmark: { title: 'Webhook bookmark' } },
  });

  // Turn it off, then delete it.
  await item.getByRole('button', { name: 'Turn off webhook E2E receiver' }).click();
  await expect(item).toContainText('turned off');
  await item.getByRole('button', { name: 'Delete webhook E2E receiver' }).click();
  await expect(section.getByText('No webhooks yet.')).toBeVisible();
});
