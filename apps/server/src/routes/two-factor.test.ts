import {
  authResponseSchema,
  recoveryCodesSchema,
  twoFactorChallengeSchema,
  twoFactorSetupSchema,
  twoFactorStatusSchema,
} from '@hort/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { base32Decode, hotp, timeStep } from '../auth/totp.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';

const EMAIL = 'ada@example.org';
const PASSWORD = 'correct horse';
const START = new Date('2026-06-01T12:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
});
afterEach(() => {
  vi.useRealTimers();
});

/** The app's code for "now"; `ahead` moves to later 30-second steps. */
const codeFor = (secret: string, ahead = 0) =>
  hotp(base32Decode(secret), timeStep(new Date()) + ahead);
const later = (seconds: number) => {
  vi.setSystemTime(new Date(Date.now() + seconds * 1000));
};

async function setup() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: EMAIL, password: PASSWORD });
  const status = async () =>
    twoFactorStatusSchema.parse(await (await client.get('/api/auth/2fa')).json());
  /** Turns 2FA on and returns the secret and the recovery codes. */
  const enable = async () => {
    const setupRes = await client.post('/api/auth/2fa/setup', { password: PASSWORD });
    expect(setupRes.status).toBe(200);
    const { secret, otpauthUrl, qrCode } = twoFactorSetupSchema.parse(await setupRes.json());
    expect(otpauthUrl).toContain(`secret=${secret}`);
    expect(qrCode).toMatch(/^data:image\/svg\+xml;base64,/);
    const res = await client.post('/api/auth/2fa/enable', { code: codeFor(secret) });
    expect(res.status).toBe(200);
    const { recoveryCodes } = recoveryCodesSchema.parse(await res.json());
    return { secret, recoveryCodes };
  };
  const login = async (other = createClient(ctx.app)) => {
    const res = await other.post('/api/auth/login', { email: EMAIL, password: PASSWORD });
    return { client: other, res };
  };
  return { ...ctx, client, status, enable, login };
}

describe('two-factor sign-in', () => {
  it('turns on with a code from the app and hands out recovery codes', async () => {
    const { status, enable, client } = await setup();
    expect(await status()).toEqual({ enabled: false, recoveryCodesLeft: 0 });
    const { recoveryCodes } = await enable();
    expect(recoveryCodes).toHaveLength(10);
    expect(recoveryCodes[0]).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
    expect(new Set(recoveryCodes).size).toBe(10);
    expect(await status()).toEqual({ enabled: true, recoveryCodesLeft: 10 });
    // The current session stays signed in.
    expect((await client.get('/api/auth/me')).status).toBe(200);
    await expectApiError(
      await client.post('/api/auth/2fa/setup', { password: PASSWORD }),
      409,
      'CONFLICT',
    );
  });

  it('needs the password to start and the right code to finish the setup', async () => {
    const { client, status } = await setup();
    const wrong = await expectApiError(
      await client.post('/api/auth/2fa/setup', { password: 'wrong password' }),
      401,
      'INVALID_CREDENTIALS',
    );
    // Only the password was asked for, not the email.
    expect(wrong.error.issues).toEqual([{ path: ['password'], code: 'wrong_password' }]);
    await expectApiError(
      await client.post('/api/auth/2fa/enable', { code: '123456' }),
      409,
      'CONFLICT',
    );
    const { secret } = twoFactorSetupSchema.parse(
      await (await client.post('/api/auth/2fa/setup', { password: PASSWORD })).json(),
    );
    await expectApiError(
      await client.post('/api/auth/2fa/enable', { code: codeFor(secret, 3) }),
      401,
      'INVALID_TWO_FACTOR_CODE',
    );
    // An unfinished setup does not change how one signs in.
    expect((await status()).enabled).toBe(false);
  });

  it('asks for the second factor at sign-in and rejects replayed codes', async () => {
    const { enable, login } = await setup();
    const { secret } = await enable();

    later(30);
    const { client: other, res } = await login();
    expect(res.status).toBe(202);
    const { challenge } = twoFactorChallengeSchema.parse(await res.json());
    expect((await other.get('/api/auth/me')).status).toBe(401);

    await expectApiError(
      await other.post('/api/auth/login/2fa', { challenge, code: '000000' }),
      401,
      'INVALID_TWO_FACTOR_CODE',
    );
    const code = codeFor(secret);
    const ok = await other.post('/api/auth/login/2fa', {
      challenge,
      code: `${code.slice(0, 3)} ${code.slice(3)}`,
    });
    expect(authResponseSchema.parse(await ok.json()).user.email).toBe(EMAIL);
    expect((await other.get('/api/auth/me')).status).toBe(200);

    // The same code cannot sign in a second time, and the challenge is used up.
    const second = twoFactorChallengeSchema.parse(await (await login()).res.json());
    await expectApiError(
      await other.post('/api/auth/login/2fa', {
        challenge: second.challenge,
        code,
      }),
      401,
      'INVALID_TWO_FACTOR_CODE',
    );
    await expectApiError(
      await other.post('/api/auth/login/2fa', { challenge, code: codeFor(secret, 1) }),
      401,
      'TWO_FACTOR_EXPIRED',
    );
  });

  it('signs in with a recovery code once', async () => {
    const { enable, login, status } = await setup();
    const { recoveryCodes } = await enable();
    const code = recoveryCodes[0] ?? '';
    const first = twoFactorChallengeSchema.parse(await (await login()).res.json());
    const { client: other } = await login();
    expect(
      (
        await other.post('/api/auth/login/2fa', {
          challenge: first.challenge,
          code: code.toUpperCase(),
        })
      ).status,
    ).toBe(200);
    expect((await status()).recoveryCodesLeft).toBe(9);
    const again = twoFactorChallengeSchema.parse(await (await login()).res.json());
    await expectApiError(
      await other.post('/api/auth/login/2fa', { challenge: again.challenge, code }),
      401,
      'INVALID_TWO_FACTOR_CODE',
    );
  });

  it('ends a challenge after five wrong codes and after five minutes', async () => {
    const { enable, login } = await setup();
    const { secret } = await enable();
    const { client: other, res } = await login();
    const { challenge } = twoFactorChallengeSchema.parse(await res.json());
    for (let i = 0; i < 5; i++) {
      await expectApiError(
        await other.post('/api/auth/login/2fa', { challenge, code: '000000' }),
        401,
        'INVALID_TWO_FACTOR_CODE',
      );
    }
    await expectApiError(
      await other.post('/api/auth/login/2fa', { challenge, code: codeFor(secret, 1) }),
      401,
      'TWO_FACTOR_EXPIRED',
    );

    const slow = twoFactorChallengeSchema.parse(await (await login()).res.json());
    later(5 * 60 + 1);
    await expectApiError(
      await other.post('/api/auth/login/2fa', { challenge: slow.challenge, code: codeFor(secret) }),
      401,
      'TWO_FACTOR_EXPIRED',
    );
  });

  it('signs out other sessions when turned on', async () => {
    const { enable, login } = await setup();
    const { client: other } = await login();
    expect((await other.get('/api/auth/me')).status).toBe(200);
    await enable();
    expect((await other.get('/api/auth/me')).status).toBe(401);
  });

  it('replaces recovery codes and turns off with password and code', async () => {
    const { client, enable, status, login } = await setup();
    const { secret, recoveryCodes } = await enable();
    later(30);
    await expectApiError(
      await client.post('/api/auth/2fa/recovery-codes', {
        password: 'wrong',
        code: codeFor(secret),
      }),
      401,
      'INVALID_CREDENTIALS',
    );
    const fresh = recoveryCodesSchema.parse(
      await (
        await client.post('/api/auth/2fa/recovery-codes', {
          password: PASSWORD,
          code: codeFor(secret),
        })
      ).json(),
    ).recoveryCodes;
    expect(fresh).not.toContain(recoveryCodes[0]);
    await expectApiError(
      await client.post('/api/auth/2fa/disable', { password: PASSWORD, code: recoveryCodes[0] }),
      401,
      'INVALID_TWO_FACTOR_CODE',
    );
    expect(
      (await client.post('/api/auth/2fa/disable', { password: PASSWORD, code: fresh[0] })).status,
    ).toBe(204);
    expect(await status()).toEqual({ enabled: false, recoveryCodesLeft: 0 });
    expect((await login()).res.status).toBe(200);
  });

  it('cannot be changed with an API token, and tokens keep working', async () => {
    const { client, enable, app } = await setup();
    const token = (
      (await (await client.post('/api/tokens', { name: 'Script' })).json()) as {
        token: string;
      }
    ).token;
    await enable();
    const script = createClient(app, { authorization: `Bearer ${token}` });
    expect((await script.get('/api/bookmarks')).status).toBe(200);
    await expectApiError(await script.get('/api/auth/2fa'), 403, 'FORBIDDEN');
    await expectApiError(
      await script.post('/api/auth/2fa/disable', { password: PASSWORD, code: '123456' }),
      403,
      'FORBIDDEN',
    );
  });
});
