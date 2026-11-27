import type {
  AuthStatus,
  LoginRequest,
  RecoveryCodes,
  RegisterRequest,
  TwoFactorConfirmRequest,
  TwoFactorSetup,
  TwoFactorStatus,
  User,
} from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, omitUndefined, unwrap } from './client.js';

export const authKeys = {
  me: ['auth', 'me'] as const,
  status: ['auth', 'status'] as const,
};

/** The signed-in user, or `null` when signed out. */
export const meQuery = queryOptions({
  queryKey: authKeys.me,
  // /auth/session answers 200 with `user: null` when signed out (no console error for a 401).
  queryFn: async (): Promise<User | null> => (await unwrap(api.GET('/auth/session'))).user,
  staleTime: 5 * 60 * 1000,
});

export const authStatusQuery = queryOptions({
  queryKey: authKeys.status,
  queryFn: (): Promise<AuthStatus> => unwrap(api.GET('/auth/status')),
});

/** Signed in, or the password was right and the second factor is needed (ADR 0038). */
export type LoginResult = { user: User } | { challenge: string };

export async function login(body: LoginRequest): Promise<LoginResult> {
  const result = await unwrap(api.POST('/auth/login', { body }));
  return 'challenge' in result ? { challenge: result.challenge } : { user: result.user };
}

export async function loginWithSecondFactor(challenge: string, code: string): Promise<User> {
  return (await unwrap(api.POST('/auth/login/2fa', { body: { challenge, code } }))).user;
}

export const twoFactorKeys = { status: ['auth', '2fa'] as const };

export const twoFactorStatusQuery = queryOptions({
  queryKey: twoFactorKeys.status,
  queryFn: (): Promise<TwoFactorStatus> => unwrap(api.GET('/auth/2fa')),
});

export function startTwoFactorSetup(password: string): Promise<TwoFactorSetup> {
  return unwrap(api.POST('/auth/2fa/setup', { body: { password } }));
}

export async function enableTwoFactor(code: string): Promise<string[]> {
  return (await unwrap(api.POST('/auth/2fa/enable', { body: { code } }))).recoveryCodes;
}

export async function disableTwoFactor(body: TwoFactorConfirmRequest): Promise<void> {
  await unwrap(api.POST('/auth/2fa/disable', { body }));
}

export function newRecoveryCodes(body: TwoFactorConfirmRequest): Promise<RecoveryCodes> {
  return unwrap(api.POST('/auth/2fa/recovery-codes', { body }));
}

export async function register(body: RegisterRequest): Promise<User> {
  return (
    await unwrap(
      api.POST('/auth/register', {
        body: { ...omitUndefined(body), email: body.email, password: body.password },
      }),
    )
  ).user;
}

export async function logout(): Promise<void> {
  await unwrap(api.POST('/auth/logout'));
}

export async function checkInvite(token: string): Promise<boolean> {
  return (await unwrap(api.GET('/auth/invites/{token}', { params: { path: { token } } }))).valid;
}

export function checkResetLink(token: string): Promise<{ valid: boolean; email: string | null }> {
  return unwrap(api.GET('/auth/reset/{token}', { params: { path: { token } } }));
}

export async function resetPassword(token: string, password: string): Promise<void> {
  await unwrap(api.POST('/auth/reset-password', { body: { token, password } }));
}
