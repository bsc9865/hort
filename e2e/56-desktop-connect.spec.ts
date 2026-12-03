import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { request as playwrightRequest } from '@playwright/test';
import { ADMIN, ensureAdmin, expect, expectNoA11yViolations, test } from './fixtures.js';

/** Stands in for the desktop app's loopback listener (ADR 0083). */
async function loopback() {
  let resolveCallback: (url: URL) => void = () => undefined;
  const callback = new Promise<URL>((resolve) => {
    resolveCallback = resolve;
  });
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== '/callback') {
      res.writeHead(404).end();
      return;
    }
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end('<title>App connected</title><p>done</p>');
    resolveCallback(url);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as AddressInfo).port,
    callback,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  };
}

test('the desktop app signs in through the browser', async ({ page, request, baseURL }) => {
  await ensureAdmin(request);
  const app = await loopback();
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = randomBytes(16).toString('base64url');
  try {
    const params = new URLSearchParams({
      port: String(app.port),
      challenge,
      state,
      name: 'Hort Desktop (Linux)',
    });
    // Signed out: the sign-in comes first, then the confirmation.
    await page.goto(`/connect-app?${params.toString()}`);
    await expect(page).toHaveURL(/\/login/);
    await page.getByLabel('Email').fill(ADMIN.email);
    await page.getByLabel('Password').fill(ADMIN.password);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('heading', { name: 'Connect the app' })).toBeVisible();
    await expect(
      page.getByText(`“Hort Desktop (Linux)” wants to sign in to your account ${ADMIN.email}.`),
    ).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole('button', { name: 'Connect' }).click();

    const callback = await app.callback;
    expect(callback.searchParams.get('state')).toBe(state);
    const code = callback.searchParams.get('code') ?? '';

    // The app (no browser cookies) exchanges the code for its own session.
    const desktop = await playwrightRequest.newContext(baseURL ? { baseURL } : {});
    try {
      const exchanged = await desktop.post('/api/auth/app-grants/exchange', {
        data: { code, verifier },
      });
      expect(exchanged.status()).toBe(200);
      const session = (await (await desktop.get('/api/auth/session')).json()) as {
        user: { email: string } | null;
      };
      expect(session.user?.email).toBe(ADMIN.email);
    } finally {
      await desktop.dispose();
    }
  } finally {
    await app.close();
  }
});

test('an incomplete connect link explains itself', async ({ page, request }) => {
  await ensureAdmin(request);
  await page.goto('/login');
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.getByLabel('Password').fill(ADMIN.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Cockpit', exact: true })).toBeVisible();
  await page.goto('/connect-app?port=80');
  await expect(page.getByRole('alert')).toHaveText(
    'This link is incomplete. Start the sign-in again in the app.',
  );
});
