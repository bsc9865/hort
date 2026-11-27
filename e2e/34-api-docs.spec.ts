import { ensureAdmin, expect, expectNoA11yViolations, test } from './fixtures.js';

test.beforeEach(async ({ request }) => {
  await ensureAdmin(request);
});

test('the API reference works without signing in, with filter, deep links and curl', async ({
  page,
}) => {
  await page.goto('/api-docs');
  await expect(page.getByRole('heading', { name: 'API reference', level: 1 })).toBeVisible();
  const tags = page.getByRole('region', { name: 'Tags', exact: true });
  await expect(tags.getByRole('heading', { name: /\/tags\/merge/ })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByLabel('Filter endpoints').fill('/tags/merge');
  await expect(page.getByRole('article')).toHaveCount(1);
  const merge = page.getByRole('article').first();
  await expect(merge).toContainText('sourceIds');
  await merge.getByText('Example with curl').click();
  await expect(merge.locator('pre')).toContainText(
    `curl -X POST '${new URL(page.url()).origin}/api/tags/merge'`,
  );
  await page.getByLabel('Filter endpoints').fill('no endpoint has this name');
  await expect(page.getByText('No endpoint matches the filter.')).toBeVisible();

  // Deep link straight to an endpoint (a fresh page load).
  await page.goto('about:blank');
  await page.goto('/api-docs#get-bookmarks');
  await expect(page.locator('#get-bookmarks')).toBeInViewport();
  await expect(page.getByRole('link', { name: 'OpenAPI document (JSON)' })).toHaveAttribute(
    'href',
    '/api/openapi.json',
  );
});
