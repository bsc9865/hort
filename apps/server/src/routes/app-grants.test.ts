import { createHash, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AppGrants } from '../auth/app-grants.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';

const pkce = () => {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};
const STATE = 'state-1234567890abcdef';

async function signedIn() {
  const { app } = createTestApp();
  const browser = createClient(app);
  await browser.post('/api/auth/register', { email: 'me@example.org', password: 'correct horse' });
  return { app, browser };
}

describe('signing an app in through the browser (ADR 0083)', () => {
  it('hands the app a session for the confirming user', async () => {
    const { app, browser } = await signedIn();
    const { verifier, challenge } = pkce();
    const grant = await browser.post('/api/auth/app-grants', {
      port: 49152,
      challenge,
      state: STATE,
      name: 'Hort Desktop (macOS)',
    });
    expect(grant.status).toBe(200);
    const redirect = new URL(((await grant.json()) as { redirect: string }).redirect);
    expect(redirect.origin).toBe('http://127.0.0.1:49152');
    expect(redirect.pathname).toBe('/callback');
    expect(redirect.searchParams.get('state')).toBe(STATE);
    const code = redirect.searchParams.get('code') ?? '';

    // The app: no browser origin, its own user agent.
    const desktop = createClient(app, { 'user-agent': 'Hort Desktop/1.0.0 (macOS)' });
    const exchanged = await desktop.post('/api/auth/app-grants/exchange', { code, verifier });
    expect(exchanged.status).toBe(200);
    expect(await exchanged.json()).toMatchObject({ user: { email: 'me@example.org' } });
    const me = (await (await desktop.get('/api/auth/session')).json()) as {
      user: { email: string } | null;
    };
    expect(me.user?.email).toBe('me@example.org');

    // One time only.
    await expectApiError(
      await desktop.post('/api/auth/app-grants/exchange', { code, verifier }),
      400,
      'APP_GRANT_INVALID',
    );
  });

  it('refuses a wrong verifier and spends the code', async () => {
    const { app, browser } = await signedIn();
    const { verifier, challenge } = pkce();
    const grant = (await (
      await browser.post('/api/auth/app-grants', {
        port: 50000,
        challenge,
        state: STATE,
        name: 'X',
      })
    ).json()) as { redirect: string };
    const code = new URL(grant.redirect).searchParams.get('code') ?? '';
    const desktop = createClient(app);
    await expectApiError(
      await desktop.post('/api/auth/app-grants/exchange', { code, verifier: pkce().verifier }),
      400,
      'APP_GRANT_INVALID',
    );
    await expectApiError(
      await desktop.post('/api/auth/app-grants/exchange', { code, verifier }),
      400,
      'APP_GRANT_INVALID',
    );
  });

  it('needs a signed-in browser and a valid request', async () => {
    const { app, browser } = await signedIn();
    const { challenge } = pkce();
    const body = { port: 50000, challenge, state: STATE, name: 'X' };
    await expectApiError(
      await createClient(app).post('/api/auth/app-grants', body),
      401,
      'UNAUTHORIZED',
    );
    await expectApiError(
      await browser.post('/api/auth/app-grants', { ...body, port: 80 }),
      400,
      'VALIDATION_FAILED',
    );
    const token = (await (
      await browser.post('/api/tokens', { name: 'script', scope: 'write' })
    ).json()) as { token: string };
    await expectApiError(
      await createClient(app, { authorization: `Bearer ${token.token}` }).post(
        '/api/auth/app-grants',
        body,
      ),
      403,
      'FORBIDDEN',
    );
  });

  it('sends the iPhone app its code at hort-app://callback (ADR 0087)', async () => {
    const { app, browser } = await signedIn();
    const { verifier, challenge } = pkce();
    const grant = await browser.post('/api/auth/app-grants', {
      callback: 'hort-app',
      challenge,
      state: STATE,
      name: 'Hort (iPhone)',
    });
    expect(grant.status).toBe(200);
    const redirect = new URL(((await grant.json()) as { redirect: string }).redirect);
    expect(`${redirect.protocol}//${redirect.host}${redirect.pathname}`).toBe(
      'hort-app://callback',
    );
    expect(redirect.searchParams.get('state')).toBe(STATE);
    const phone = createClient(app, { 'user-agent': 'Hort/1.5.0 (iOS)' });
    const exchanged = await phone.post('/api/auth/app-grants/exchange', {
      code: redirect.searchParams.get('code') ?? '',
      verifier,
    });
    expect(exchanged.status).toBe(200);

    // Exactly one way back.
    await expectApiError(
      await browser.post('/api/auth/app-grants', {
        port: 49152,
        callback: 'hort-app',
        challenge,
        state: STATE,
        name: 'Both',
      }),
      400,
      'VALIDATION_FAILED',
    );
    await expectApiError(
      await browser.post('/api/auth/app-grants', { challenge, state: STATE, name: 'Neither' }),
      400,
      'VALIDATION_FAILED',
    );
  });

  it('gives the browser extension an API token through a page on this server (ADR 0102)', async () => {
    const { app, browser } = await signedIn();
    const { verifier, challenge } = pkce();
    const grant = await browser.post('/api/auth/app-grants', {
      callback: 'extension',
      challenge,
      state: STATE,
      name: 'Browser extension (Chrome)',
    });
    expect(grant.status).toBe(200);
    const redirect = ((await grant.json()) as { redirect: string }).redirect;
    // Same server, code in the fragment (never sent to a server).
    expect(redirect.startsWith('/extension-connected#')).toBe(true);
    const params = new URLSearchParams(redirect.slice(redirect.indexOf('#') + 1));
    expect(params.get('state')).toBe(STATE);
    const code = params.get('code') ?? '';

    // An extension code never becomes a session.
    const other = pkce();
    const sessionTry = (await (
      await browser.post('/api/auth/app-grants', {
        callback: 'extension',
        challenge: other.challenge,
        state: STATE,
        name: 'X',
      })
    ).json()) as { redirect: string };
    const sessionCode = new URLSearchParams(sessionTry.redirect.split('#')[1]).get('code') ?? '';
    await expectApiError(
      await createClient(app).post('/api/auth/app-grants/exchange', {
        code: sessionCode,
        verifier: other.verifier,
      }),
      400,
      'APP_GRANT_INVALID',
    );

    // The extension's own origin, as browsers send it.
    const extension = createClient(app, { origin: 'chrome-extension://abcdefghijklmnop' });
    const exchanged = await extension.post('/api/auth/app-grants/token', { code, verifier });
    expect(exchanged.status).toBe(201);
    const created = (await exchanged.json()) as { token: string; name: string; scope: string };
    expect(created).toMatchObject({ name: 'Browser extension (Chrome)', scope: 'write' });
    const me = (await (
      await createClient(app, { authorization: `Bearer ${created.token}` }).get('/api/auth/me')
    ).json()) as { user: { email: string } };
    expect(me.user.email).toBe('me@example.org');
    // Listed (and revocable) with the user's other tokens.
    const { items: tokens } = (await (await browser.get('/api/tokens')).json()) as {
      items: { name: string }[];
    };
    expect(tokens.map((t) => t.name)).toContain('Browser extension (Chrome)');

    // One time only.
    await expectApiError(
      await extension.post('/api/auth/app-grants/token', { code, verifier }),
      400,
      'APP_GRANT_INVALID',
    );
  });

  it('never turns an app code into a token', async () => {
    const { app, browser } = await signedIn();
    const { verifier, challenge } = pkce();
    const grant = (await (
      await browser.post('/api/auth/app-grants', {
        port: 50000,
        challenge,
        state: STATE,
        name: 'X',
      })
    ).json()) as { redirect: string };
    const code = new URL(grant.redirect).searchParams.get('code') ?? '';
    await expectApiError(
      await createClient(app).post('/api/auth/app-grants/token', { code, verifier }),
      400,
      'APP_GRANT_INVALID',
    );
  });

  it('lets codes expire', () => {
    const grants = new AppGrants();
    const { verifier, challenge } = pkce();
    const code = grants.issue('user-1', challenge, 0);
    expect(grants.redeem(code, verifier, 5 * 60 * 1000 + 1)).toBeNull();
    const fresh = grants.issue('user-1', challenge, 0);
    expect(grants.redeem(fresh, verifier, 1000)).toBe('user-1');
  });
});
