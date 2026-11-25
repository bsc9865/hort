import type { AuthStatus, LoginRequest, RegisterRequest, User } from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { ApiRequestError, api, unwrap } from './client.js';

export const authKeys = {
  me: ['auth', 'me'] as const,
  status: ['auth', 'status'] as const,
};

/** The signed-in user, or `null` when signed out. */
export const meQuery = queryOptions({
  queryKey: authKeys.me,
  queryFn: async (): Promise<User | null> => {
    try {
      return (await unwrap(api.GET('/auth/me'))).user;
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'UNAUTHORIZED') return null;
      throw error;
    }
  },
  staleTime: 5 * 60 * 1000,
});

export const authStatusQuery = queryOptions({
  queryKey: authKeys.status,
  queryFn: (): Promise<AuthStatus> => unwrap(api.GET('/auth/status')),
});

export async function login(body: LoginRequest): Promise<User> {
  return (await unwrap(api.POST('/auth/login', { body }))).user;
}

export async function register({ locale, ...rest }: RegisterRequest): Promise<User> {
  // Zod infers `locale?: Locale | undefined`; the OpenAPI type wants the key omitted instead.
  const body = locale ? { ...rest, locale } : rest;
  return (await unwrap(api.POST('/auth/register', { body }))).user;
}

export async function logout(): Promise<void> {
  await unwrap(api.POST('/auth/logout'));
}
