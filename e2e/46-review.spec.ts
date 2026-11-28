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

test('review highlights with spaced repetition, graded by keyboard', async ({ page }) => {
  const text = `Remember this idea ${String(Date.now())}`;
  const { id } = (await (
    await page.request.post('/api/bookmarks', {
      data: { url: `${FIXTURE_ORIGIN}/article?review=1`, title: 'Review Source' },
    })
  ).json()) as { id: string };
  await page.request.post(`/api/bookmarks/${id}/highlights`, {
    data: { text, prefix: '', suffix: '', position: 1, color: 'yellow', note: 'Why it matters' },
  });

  await page.goto('/highlights');
  await page.getByRole('link', { name: /^Review \(\d+ due\)$/ }).click();
  await expect(page.getByRole('heading', { name: 'Review highlights', level: 1 })).toBeVisible();
  const card = page.getByRole('region', { name: 'Highlight' });
  await expectNoA11yViolations(page);

  // Earlier tests may have left highlights: grade them "easy" until ours comes up.
  for (let i = 0; i < 25; i += 1) {
    await expect(card.locator('blockquote')).toBeVisible();
    if ((await card.locator('blockquote').innerText()) === text) break;
    await page.keyboard.press('4');
  }
  await expect(card.locator('blockquote')).toHaveText(text);
  await card.getByRole('button', { name: 'Show note' }).click();
  await expect(card.getByText('Why it matters')).toBeVisible();
  await page.keyboard.press('3');
  // Graded: the next card, or the end of the session.
  await expect(page.getByText(text)).toHaveCount(0);
});
