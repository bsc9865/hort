import { type Page } from '@playwright/test';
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

/** Selects `phrase` inside the article (like dragging over it with the mouse). */
async function select(page: Page, phrase: string) {
  await page.evaluate((text) => {
    const root = document.querySelector('.reader-content');
    if (!root) throw new Error('no article');
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const index = (node.textContent ?? '').indexOf(text);
      if (index === -1) continue;
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + text.length);
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      return;
    }
    throw new Error(`"${text}" not found`);
  }, phrase);
}

test('highlight text in the reader, add notes, find them in the global list', async ({ page }) => {
  // Archiving runs a real browser; allow for slow CI machines.
  test.setTimeout(150_000);
  const bookmark = (await (
    await page.request.post('/api/bookmarks', {
      data: { url: `${FIXTURE_ORIGIN}/long-read?highlights=1` },
    })
  ).json()) as { id: string };
  await page.request.post(`/api/bookmarks/${bookmark.id}/archive`);
  await expect
    .poll(
      async () =>
        (
          (await (await page.request.get(`/api/bookmarks/${bookmark.id}/snapshots`)).json()) as {
            archive: { state: string } | null;
          }
        ).archive?.state,
      { timeout: 90_000 },
    )
    .toBe('done');

  await page.goto(`/read/${bookmark.id}`);
  const article = page.locator('.reader-content');
  await expect(article.getByText('Paragraph 3: archived pages')).toBeVisible();

  // Select text, pick a color in the toolbar.
  await select(page, 'Paragraph 3: archived pages stay readable');
  const toolbar = page.getByRole('toolbar', { name: 'Highlight the selected text' });
  await toolbar.getByRole('button', { name: 'Highlight in Green' }).click();
  const mark = article.locator('mark[data-highlight]');
  await expect(mark).toHaveText('Paragraph 3: archived pages stay readable');
  await expect(mark).toHaveAttribute('data-color', 'green');
  await expect(toolbar).toBeHidden();

  // Keyboard: H highlights the selection in yellow.
  await select(page, 'Paragraph 7');
  await page.keyboard.press('h');
  await expect(article.locator('mark[data-color="yellow"]')).toHaveText('Paragraph 7');

  // The panel lists both; add a note and change a color.
  await page.getByRole('button', { name: 'Highlights (2)' }).click();
  const panel = page.getByRole('complementary', { name: 'Highlights in this article' });
  const first = panel.getByRole('listitem').first();
  await expect(first.getByText('Paragraph 3: archived pages stay readable')).toBeVisible();
  await first.getByRole('button', { name: 'Add note' }).click();
  await first.getByLabel('Note').fill('Key **idea**');
  await first.getByRole('button', { name: 'Save note' }).click();
  await expect(first.locator('strong', { hasText: 'idea' })).toBeVisible();
  await first.getByRole('group', { name: 'Color' }).getByRole('button', { name: 'Blue' }).click();
  await expect(article.locator('mark[data-color="blue"]')).toHaveText(
    'Paragraph 3: archived pages stay readable',
  );
  await expectNoA11yViolations(page);

  // Survives a reload.
  await page.reload();
  await expect(article.locator('mark[data-highlight]')).toHaveCount(2);

  // Global list with search and color filter.
  await page.goto('/highlights');
  const list = page.getByRole('list', { name: 'Highlights' });
  await expect(list.getByText('Paragraph 3: archived pages stay readable')).toBeVisible();
  await page.getByLabel('Search highlights').fill('idea');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await page.getByLabel('Search highlights').fill('');
  await page.getByLabel('Color').selectOption({ label: 'Yellow' });
  await expect(list.getByRole('listitem').first()).toContainText('Paragraph 7');
  await expectNoA11yViolations(page);

  // In the JSON export.
  const exported = (await (await page.request.get('/api/export?format=json')).json()) as {
    highlights: { text: string; note: string }[];
  };
  expect(exported.highlights).toEqual(
    expect.arrayContaining([expect.objectContaining({ note: 'Key **idea**' })]),
  );

  // Delete from the panel.
  await page.goto(`/read/${bookmark.id}`);
  await page.getByRole('button', { name: 'Highlights (2)' }).click();
  await page.getByRole('button', { name: 'Delete highlight: Paragraph 7' }).click();
  await expect(page.getByText('Highlight deleted.')).toBeVisible();
  await expect(article.locator('mark[data-highlight]')).toHaveCount(1);
});
