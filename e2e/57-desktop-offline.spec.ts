import type { Page } from '@playwright/test';
import { ADMIN, FIXTURE_ORIGIN, ensureAdmin, expect, test } from './fixtures.js';

/**
 * The web app as the desktop app runs it (ADR 0083, 0086): a stand-in for Tauri's bridge with
 * the app's commands, its file storage and its events. `__hortEmit` sends an app event.
 */
function desktopBridge() {
  const store = new Map<string, string>();
  const callbacks = new Map<number, (event: unknown) => void>();
  const listeners = new Map<string, number[]>();
  let next = 1;
  const w = window as unknown as Record<string, unknown>;
  w.__hortEmit = (event: string, payload: unknown) => {
    for (const id of listeners.get(event) ?? []) callbacks.get(id)?.({ event, id, payload });
  };
  w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
  w.__TAURI_INTERNALS__ = {
    metadata: {
      currentWindow: { label: 'main' },
      currentWebview: { label: 'main', windowLabel: 'main' },
    },
    transformCallback: (callback: (event: unknown) => void) => {
      const id = next++;
      callbacks.set(id, callback);
      return id;
    },
    unregisterCallback: (id: number) => callbacks.delete(id),
    invoke: (command: string, args: Record<string, unknown> = {}) => {
      switch (command) {
        case 'desktop_info':
          return Promise.resolve({
            serverUrl: location.origin,
            shortcut: 'CommandOrControl+Shift+Space',
            defaultShortcut: 'CommandOrControl+Shift+Space',
            autostart: false,
            version: '9.9.9',
            updateCheck: false,
            mobile: false,
          });
        case 'take_shared_links':
          return Promise.resolve([]);
        case 'cache_get':
          return Promise.resolve(store.get(String(args.key)) ?? null);
        case 'cache_set':
          store.set(String(args.key), String(args.value));
          return Promise.resolve(null);
        case 'cache_remove':
          store.delete(String(args.key));
          return Promise.resolve(null);
        case 'plugin:event|listen': {
          const event = String(args.event);
          listeners.set(event, [...(listeners.get(event) ?? []), Number(args.handler)]);
          return Promise.resolve(Number(args.handler));
        }
        default:
          return Promise.resolve(null);
      }
    },
  };
}

/** The app's proxy answers itself while the server is out of reach. */
async function goOffline(page: Page) {
  await page.route('**/api/**', (route) =>
    route.fulfill({ status: 503, headers: { 'x-hort-desktop': 'offline' }, body: '' }),
  );
}
async function goOnline(page: Page) {
  await page.unroute('**/api/**');
  await page.evaluate(() => {
    (window as unknown as { __hortEmit: (event: string, payload: unknown) => void }).__hortEmit(
      'hort://reachable',
      true,
    );
  });
}

async function createBookmark(page: Page, title: string): Promise<string> {
  const res = await page.request.post('/api/bookmarks', {
    data: { url: `${FIXTURE_ORIGIN}/article?e2e=offline-${String(Date.now())}`, title },
  });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

const list = (page: Page) => page.getByRole('list', { name: 'Bookmarks' });

test.beforeEach(async ({ page, request, consoleGuard }) => {
  // The app's own 503 answers while offline show up as failed loads.
  consoleGuard.allow(/503|Failed to load resource/);
  await ensureAdmin(request);
  await page.addInitScript(desktopBridge);
  // The desktop app's sign-in page also offers "Sign in with the browser".
  await page.goto('/login');
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.getByLabel('Password').fill(ADMIN.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Cockpit', exact: true })).toBeVisible();
});

test('changes made offline reach the server when it is back', async ({ page }) => {
  const id = await createBookmark(page, 'Offline Draft');
  await page.getByRole('link', { name: 'Library' }).click();
  await expect(list(page).getByRole('link', { name: /^Offline Draft/ })).toBeVisible();

  await goOffline(page);
  await page.getByRole('button', { name: 'Edit: Offline Draft' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit bookmark' });
  await dialog.getByLabel('Title').fill('Edited Offline');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog).toBeHidden();
  // Shown at once, and kept until the server has it.
  await expect(list(page).getByRole('link', { name: /^Edited Offline/ })).toBeVisible();
  await expect(page.getByText('1 change is waiting for the server.')).toBeVisible();
  const stored = (await (await page.request.get(`/api/bookmarks/${id}`)).json()) as {
    title: string;
  };
  expect(stored.title).toBe('Offline Draft');

  await goOnline(page);
  await expect(page.getByText('1 change is waiting for the server.')).toBeHidden();
  await expect
    .poll(
      async () =>
        ((await (await page.request.get(`/api/bookmarks/${id}`)).json()) as { title: string })
          .title,
    )
    .toBe('Edited Offline');
  await expect(list(page).getByRole('link', { name: /^Edited Offline/ })).toBeVisible();
});

test('a change to something deleted meanwhile is listed, not lost', async ({ page }) => {
  const id = await createBookmark(page, 'Gone Soon');
  await page.getByRole('link', { name: 'Library' }).click();
  await expect(list(page).getByRole('link', { name: /^Gone Soon/ })).toBeVisible();

  await goOffline(page);
  await page.getByRole('button', { name: 'Edit: Gone Soon' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit bookmark' });
  await dialog.getByLabel('Title').fill('Too Late');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog).toBeHidden();

  // Meanwhile someone deletes it for good (e.g. in the browser).
  expect((await page.request.delete(`/api/bookmarks/${id}`)).status()).toBe(204);
  expect((await page.request.delete(`/api/trash/${id}`)).status()).toBe(204);

  await goOnline(page);
  const alert = page.getByRole('alert').filter({ hasText: '1 change could not be applied:' });
  await expect(alert).toContainText(
    'Change to bookmark “Too Late” – it was deleted in the meantime',
  );
  await alert.getByRole('button', { name: 'OK' }).click();
  await expect(alert).toBeHidden();
});
