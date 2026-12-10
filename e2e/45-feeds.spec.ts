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

test('RSS feed of a collection: turn on, read without sign-in, new address', async ({
  page,
  playwright,
}) => {
  const name = `Feed Box ${String(Date.now())}`;
  const { id } = (await (
    await page.request.post('/api/collections', { data: { name } })
  ).json()) as { id: string };
  await page.request.post('/api/bookmarks', {
    data: { url: `${FIXTURE_ORIGIN}/article?feed=1`, title: 'Fed Article', collectionIds: [id] },
  });

  await page.goto(`/library?collection=${id}`);
  await page.getByRole('button', { name: `Collection actions: ${name}` }).click();
  await page.getByRole('menuitem', { name: 'RSS feed' }).click();
  const dialog = page.getByRole('dialog', { name: `RSS feed: ${name}` });
  await dialog.getByRole('button', { name: 'Turn feed on' }).click();
  const address = dialog.getByLabel('Feed address');
  await expect(address).toHaveValue(/\/api\/public\/feeds\//);
  await expectNoA11yViolations(page);
  const url = await address.inputValue();

  // A feed reader has no session.
  const reader = await playwright.request.newContext();
  const res = await reader.get(url);
  expect(res.status()).toBe(200);
  expect(await res.text()).toContain('<title>Fed Article</title>');

  await dialog.getByRole('button', { name: 'New address' }).click();
  await expect(address).not.toHaveValue(url);
  expect((await reader.get(url)).status()).toBe(404);
  await reader.dispose();
});
