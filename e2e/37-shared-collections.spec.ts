import {
  FIXTURE_ORIGIN,
  disableAutoArchive,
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

test('share a collection with an editor who adds a bookmark, then leaves', async ({
  page,
  browser,
}) => {
  // The owner's collection with one bookmark.
  const collection = (await (
    await page.request.post('/api/collections', { data: { name: 'Team Share' } })
  ).json()) as { id: string };
  await page.request.post('/api/bookmarks', {
    data: {
      url: `${FIXTURE_ORIGIN}/article?shared=1`,
      title: 'Shared reading',
      collectionIds: [collection.id],
    },
  });

  // A second person joins through an invite.
  const link = (await (await page.request.post('/api/admin/invites', { data: {} })).json()) as {
    path: string;
  };
  const invite = new URL(link.path, 'http://x').searchParams.get('invite') ?? '';
  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.request.post('/api/auth/register', {
    data: { email: 'member@example.org', password: 'member password 1', invite },
  });
  await disableAutoArchive(guestPage.request);

  // The owner shares the collection under "Share" → "With people" (review 3, N-M4).
  await page.goto(`/library?collection=${collection.id}`);
  await page.getByRole('button', { name: 'Share: Team Share' }).click();
  const dialog = page.getByRole('dialog', { name: 'Share “Team Share”' });
  await expect(dialog.getByRole('tab', { name: 'With people' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const sharing = dialog.getByRole('group', { name: 'Share with people' });
  await expect(sharing).toContainText('Not shared with anyone.');
  await sharing.getByLabel('Email of an account on this instance').fill('member@example.org');
  await sharing.getByLabel('Role', { exact: true }).selectOption({ label: 'Editor' });
  await sharing.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByText('Shared with member@example.org.')).toBeVisible();
  await expect(sharing.getByRole('list')).toContainText('member@example.org');
  await expectNoA11yViolations(page);
  await page.keyboard.press('Escape');

  // The member finds it under "Shared with me", separate from their own library.
  await guestPage.goto('/library');
  const nav = guestPage.getByRole('navigation', { name: 'Shared with me' });
  await nav.getByRole('link', { name: /Team Share/ }).click();
  await expect(guestPage.getByRole('heading', { name: 'Team Share', level: 1 })).toBeVisible();
  await expect(guestPage.getByText('your role: Editor')).toBeVisible();
  await expect(guestPage.getByRole('link', { name: /Shared reading/ })).toBeVisible();
  await expectNoA11yViolations(guestPage);

  await guestPage.getByRole('button', { name: 'Add to this collection' }).click();
  const form = guestPage.getByRole('dialog', { name: 'Add to this collection' });
  await form.getByLabel('Address (URL)').fill(`${FIXTURE_ORIGIN}/recipe?shared=1`);
  await form.getByLabel('Title').fill('Added by the member');
  await form.getByLabel('Tags').fill('team, recipe');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(guestPage.getByText('Bookmark added.')).toBeVisible();
  await expect(guestPage.getByRole('link', { name: /Added by the member/ })).toBeVisible();

  // It belongs to the owner and shows up in their collection.
  await page.goto(`/library?collection=${collection.id}`);
  await expect(page.getByRole('link', { name: /^Added by the member/ })).toBeVisible();

  // The member leaves; the share is gone for them.
  await guestPage.getByRole('button', { name: 'Leave' }).click();
  await expect(guestPage.getByText('You left “Team Share”.')).toBeVisible();
  await expect(guestPage.getByRole('navigation', { name: 'Shared with me' })).toHaveCount(0);
  await guest.close();

  // Tidy up the extra account.
  const users = (await (await page.request.get('/api/admin/users')).json()) as {
    items: { id: string; email: string }[];
  };
  const member = users.items.find((u) => u.email === 'member@example.org');
  await page.request.delete(`/api/admin/users/${member?.id ?? ''}`);
});
