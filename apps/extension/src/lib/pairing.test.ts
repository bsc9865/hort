import { describe, expect, it } from 'vitest';
import { fakeFetch } from '../test/fake-api.js';
import {
  challengeFor,
  connectUrl,
  exchangeCode,
  PAIRING_MS,
  pairingCode,
  PairingError,
  randomToken,
  type PendingPairing,
} from './pairing.js';

const pending: PendingPairing = {
  serverUrl: 'https://hort.example.org',
  verifier: 'v'.repeat(43),
  state: 'state-1234567890abcdef',
  createdAt: 1000,
};

describe('Connect with Hort (ADR 0102)', () => {
  it('derives the S256 challenge of RFC 7636', async () => {
    expect(await challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
    expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(randomToken());
  });

  it('opens the confirmation page for the extension', () => {
    const url = new URL(
      connectUrl('http://localhost:3000', { challenge: 'c', state: 's', name: 'Browser (X)' }),
    );
    expect(url.origin + url.pathname).toBe('http://localhost:3000/connect-app');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      callback: 'extension',
      challenge: 'c',
      state: 's',
      name: 'Browser (X)',
    });
  });

  it('only takes the code from its own server, page and state, while the pairing is fresh', () => {
    const done = `https://hort.example.org/extension-connected#code=abc&state=${pending.state}`;
    expect(pairingCode(done, pending, 2000)).toBe('abc');
    expect(pairingCode(done, null)).toBeNull();
    expect(pairingCode(done, pending, 1000 + PAIRING_MS + 1)).toBeNull();
    expect(pairingCode(done, { ...pending, error: 'NETWORK' }, 2000)).toBeNull();
    expect(pairingCode(done.replace('hort.example.org', 'evil.example'), pending, 2000)).toBeNull();
    expect(pairingCode(done.replace('extension-connected', 'other'), pending, 2000)).toBeNull();
    expect(
      pairingCode(done.replace(pending.state, 'other-state-123456'), pending, 2000),
    ).toBeNull();
    expect(pairingCode('https://hort.example.org/extension-connected', pending, 2000)).toBeNull();
    expect(pairingCode('not a url', pending, 2000)).toBeNull();
  });

  it('exchanges the code with the verifier for a token', async () => {
    const { fetchImpl, calls } = fakeFetch({
      'POST /auth/app-grants/token': () => ({
        status: 201,
        body: {
          id: 't1',
          name: 'Browser extension (Chrome)',
          scope: 'write',
          prefix: 'hort_abc',
          createdAt: '2026-12-13T00:00:00.000Z',
          lastUsedAt: null,
          expiresAt: null,
          token: 'hort_secret',
        },
      }),
    });
    expect(await exchangeCode(pending, 'abc', fetchImpl)).toEqual({
      serverUrl: 'https://hort.example.org',
      token: 'hort_secret',
    });
    expect(calls.at(-1)?.body).toEqual({ code: 'abc', verifier: pending.verifier });
  });

  it('reports the server error code', async () => {
    const { fetchImpl } = fakeFetch({
      'POST /auth/app-grants/token': () => ({
        status: 400,
        body: { error: { code: 'APP_GRANT_INVALID', message: 'expired' } },
      }),
    });
    await expect(exchangeCode(pending, 'abc', fetchImpl)).rejects.toEqual(
      new PairingError('APP_GRANT_INVALID'),
    );
  });
});
