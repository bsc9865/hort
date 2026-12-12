import type { Browser } from '@playwright/test';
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

/** A visitor without an account (fresh browser context, no cookies). */
async function visitor(browser: Browser) {
  const context = await browser.newContext();
  return { context, page: await context.newPage() };
}

test('share a collection publicly, then revoke the link', async ({ page, browser }) => {
  const res = await page.request.post('/api/collections', { data: { name: 'Shared Radio' } });
  const { id } = (await res.json()) as { id: string };
  await page.request.post('/api/bookmarks', {
    data: {
      url: `${FIXTURE_ORIGIN}/article?share=1`,
      title: 'Public Article',
      note: 'my private note',
      collectionIds: [id],
    },
  });

  await page.goto(`/library?collection=${id}`);
  await page.getByRole('button', { name: 'Share: Shared Radio' }).click();
  const dialog = page.getByRole('dialog', { name: 'Share “Shared Radio”' });
  await dialog.getByRole('tab', { name: 'Public link' }).click();
  await expect(dialog.getByText('Not shared yet.')).toBeVisible();
  await expectNoA11yViolations(page);
  await dialog.getByRole('button', { name: 'Create link' }).click();
  const link = dialog.getByRole('link', { name: /\/s\// });
  const url = (await link.textContent()) ?? '';
  expect(url).toMatch(/\/s\/[\w-]{32}$/);

  const guest = await visitor(browser);
  await guest.page.goto(url);
  await expect(guest.page.getByRole('heading', { name: 'Shared Radio', level: 1 })).toBeVisible();
  const item = guest.page.getByRole('link', { name: 'Public Article' });
  await expect(item).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(guest.page.getByText('my private note')).toHaveCount(0);
  await guest.page.getByPlaceholder('Filter links').fill('nothing like this');
  await expect(guest.page.getByText('No links match.')).toBeVisible();
  await guest.page.getByPlaceholder('Filter links').fill('');
  await expectNoA11yViolations(guest.page);

  await dialog.getByRole('button', { name: 'Revoke link: Shared Radio' }).click();
  await dialog.getByRole('alert').getByRole('button', { name: 'Revoke' }).click();
  await expect(dialog.getByText('Not shared yet.')).toBeVisible();

  await guest.page.reload();
  await expect(guest.page.getByRole('heading', { name: 'Link not found' })).toBeVisible();
  await guest.context.close();
});

test('password-protected tab share', async ({ page, browser }) => {
  const tab = (await (
    await page.request.post('/api/dashboard/tabs', { data: { name: 'Shared Tab' } })
  ).json()) as { id: string };
  const group = (await (
    await page.request.post('/api/dashboard/groups', { data: { tabId: tab.id, name: 'Reading' } })
  ).json()) as { id: string };
  await page.request.post('/api/dashboard/items', {
    data: { groupId: group.id, url: `${FIXTURE_ORIGIN}/recipe?share=tab`, title: 'Tab Link' },
  });

  await page.goto(`/?tab=${tab.id}`);
  await page.getByRole('button', { name: 'Share: Shared Tab' }).click();
  const dialog = page.getByRole('dialog', { name: 'Share “Shared Tab”' });
  await dialog.getByLabel('Password (optional)').fill('open sesame');
  await dialog.getByRole('button', { name: 'Create link' }).click();
  await expect(dialog.getByText(/password protected/)).toBeVisible();
  const url = (await dialog.getByRole('link', { name: /\/s\// }).textContent()) ?? '';

  const guest = await visitor(browser);
  await guest.page.goto(url);
  await expect(guest.page.getByRole('heading', { name: 'Password required' })).toBeVisible();
  await expectNoA11yViolations(guest.page);
  await guest.page.getByLabel('Password').fill('wrong');
  await guest.page.getByRole('button', { name: 'Open' }).click();
  await expect(guest.page.getByText('Wrong password.')).toBeVisible();
  await guest.page.getByLabel('Password').fill('open sesame');
  await guest.page.getByRole('button', { name: 'Open' }).click();
  await expect(guest.page.getByRole('heading', { name: 'Shared Tab', level: 1 })).toBeVisible();
  await expect(guest.page.getByRole('heading', { name: 'Reading' })).toBeVisible();
  await expect(guest.page.getByRole('link', { name: 'Tab Link' })).toBeVisible();
  // Unlocked for this browser tab: a reload does not ask again.
  await guest.page.reload();
  await expect(guest.page.getByRole('link', { name: 'Tab Link' })).toBeVisible();
  await guest.context.close();

  await page.goto('/settings?section=sharing');
  const section = page.getByRole('region', { name: 'Shared links' });
  await expect(section.getByText(/Cockpit tab: Shared Tab/)).toBeVisible();
});

test('administrators can turn public links off and on again', async ({ page, browser }) => {
  const { id } = (await (
    await page.request.post('/api/collections', { data: { name: 'Switch Test' } })
  ).json()) as { id: string };
  const { token } = (await (
    await page.request.post('/api/shares', { data: { kind: 'collection', targetId: id } })
  ).json()) as { token: string };

  await page.goto('/settings?section=admin');
  const section = page.getByRole('region', { name: 'Public links and feeds' });
  try {
    await section.getByLabel('Allow public links').uncheck();
    await expect(page.getByText('Saved.')).toBeVisible();

    await page.goto(`/library?collection=${id}`);
    await page.getByRole('button', { name: 'Share: Switch Test' }).click();
    const dialog = page.getByRole('dialog', { name: 'Share “Switch Test”' });
    await dialog.getByRole('tab', { name: 'Public link' }).click();
    await expect(dialog.getByRole('status')).toContainText('turned public links off');
    await expect(dialog.getByRole('button', { name: 'Create link' })).toBeHidden();

    const guest = await visitor(browser);
    await guest.page.goto(`/s/${token}`);
    await expect(guest.page.getByRole('heading', { name: 'Link not found' })).toBeVisible();
    await guest.context.close();
  } finally {
    await page.request.put('/api/admin/sharing', {
      data: { publicLinks: true, publicFeeds: true },
    });
  }
});
