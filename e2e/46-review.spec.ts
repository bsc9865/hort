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

  // Earlier tests may have left highlights: grade them "easy" until ours comes up. A session
  // holds 20 cards; when it ends, reloading starts the next one.
  const quote = card.locator('blockquote');
  const finished = page.getByText(/^(Done: reviewed|Nothing is due right now)/);
  for (let i = 0; i < 60; i += 1) {
    await expect(quote.or(finished)).toBeVisible();
    if (await finished.isVisible()) {
      await page.reload();
      continue;
    }
    if ((await quote.innerText()) === text) break;
    const progress = await card.getByRole('status').innerText();
    await page.keyboard.press('4');
    // Wait until the grade is saved: the progress moves on, or the session ends.
    await expect
      .poll(async () =>
        (await finished.isVisible())
          ? 'finished'
          : await card
              .getByRole('status')
              .innerText()
              .catch(() => progress),
      )
      .not.toBe(progress);
  }
  await expect(card.locator('blockquote')).toHaveText(text);
  await card.getByRole('button', { name: 'Show note' }).click();
  await expect(card.getByText('Why it matters')).toBeVisible();
  await page.keyboard.press('3');
  // Graded: the next card, or the end of the session.
  await expect(page.getByText(text)).toHaveCount(0);
});
