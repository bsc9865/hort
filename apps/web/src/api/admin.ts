import type { AdminUser, CreatedLink, CreateInviteRequest, Invite, UserRole } from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from './client.js';

export const adminKeys = {
  all: ['admin'] as const,
  users: ['admin', 'users'] as const,
  invites: ['admin', 'invites'] as const,
  registration: ['admin', 'registration'] as const,
};

export const adminUsersQuery = queryOptions({
  queryKey: adminKeys.users,
  queryFn: async ({ signal }): Promise<AdminUser[]> =>
    (await unwrap(api.GET('/admin/users', { signal }))).items,
});

export const invitesQuery = queryOptions({
  queryKey: adminKeys.invites,
  queryFn: async ({ signal }): Promise<Invite[]> =>
    (await unwrap(api.GET('/admin/invites', { signal }))).items,
});

export const registrationQuery = queryOptions({
  queryKey: adminKeys.registration,
  queryFn: async ({ signal }): Promise<boolean> =>
    (await unwrap(api.GET('/admin/registration', { signal }))).open,
});

export async function setRegistration(open: boolean): Promise<boolean> {
  return (await unwrap(api.PUT('/admin/registration', { body: { open } }))).open;
}

export function setRole(id: string, role: UserRole): Promise<AdminUser> {
  return unwrap(api.PATCH('/admin/users/{id}', { params: { path: { id } }, body: { role } }));
}

export async function deleteUser(id: string): Promise<void> {
  await unwrap(api.DELETE('/admin/users/{id}', { params: { path: { id } } }));
}

export function createResetLink(id: string): Promise<CreatedLink> {
  return unwrap(api.POST('/admin/users/{id}/reset-link', { params: { path: { id } } }));
}

export function createInvite(body: CreateInviteRequest): Promise<CreatedLink> {
  return unwrap(
    api.POST('/admin/invites', {
      body: { role: body.role ?? 'user', expiresInDays: body.expiresInDays ?? 7 },
    }),
  );
}

export async function revokeInvite(id: string): Promise<void> {
  await unwrap(api.DELETE('/admin/invites/{id}', { params: { path: { id } } }));
}
