import { INVITE_DAYS_MAX, USER_ROLES, type AdminUser, type UserRole } from '@hort/shared';
import { useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useCallback, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  adminKeys,
  adminUsersQuery,
  createInvite,
  createResetLink,
  deleteUser,
  invitesQuery,
  registrationQuery,
  revokeInvite,
  setRegistration,
  setRole,
} from '../../api/admin.js';
import { authStatusQuery, meQuery } from '../../api/auth.js';
import { Button } from '../../components/Button.js';
import { Dialog, DIALOG_ACTIONS } from '../../components/Dialog.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { useToast } from '../../components/Toast.js';
import { serverOrigin } from '../../lib/server-origin.js';
import { HelpButton } from '../../help/HelpButton.js';

/** User administration: accounts, roles, invite and reset links, registration (ADR 0042). */
export const Route = createFileRoute('/_app/admin')({
  beforeLoad: async ({ context }) => {
    const user = await context.queryClient.query({ ...meQuery, staleTime: 'static' });
    if (user?.role !== 'admin') throw redirect({ to: '/' });
  },
  component: AdminPage,
});

interface ShownLink {
  text: string;
  url: string;
}

function AdminPage() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: me } = useSuspenseQuery(meQuery);
  const mailEnabled = useQuery(authStatusQuery).data?.mailEnabled ?? false;
  const users = useQuery(adminUsersQuery);
  const invites = useQuery(invitesQuery);
  const registration = useQuery(registrationQuery);
  const [error, setError] = useState<unknown>(null);
  const [shown, setShown] = useState<ShownLink | null>(null);
  const [deleting, setDeleting] = useState<AdminUser | null>(null);
  const [inviteRole, setInviteRole] = useState<UserRole>('user');
  // As typed: a number out of range is not corrected silently, but explained (and not sent).
  const [inviteDays, setInviteDays] = useState('7');
  const days = Number(inviteDays);
  const daysValid = Number.isInteger(days) && days >= 1 && days <= INVITE_DAYS_MAX;
  const roleId = useId();
  const daysId = useId();

  const time = (value: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(value),
    );
  const refresh = () => queryClient.invalidateQueries({ queryKey: adminKeys.all });
  const act = (work: () => Promise<unknown>, message?: string) => {
    setError(null);
    work().then(
      async () => {
        await refresh();
        if (message) toast(message);
      },
      (caught: unknown) => {
        setError(caught);
      },
    );
  };
  const closeDelete = useCallback(() => {
    setDeleting(null);
  }, []);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex items-center gap-2">
        <h1 tabIndex={-1} className="text-2xl font-semibold outline-none">
          {t('admin.title')}
        </h1>
        <HelpButton topic="adminUsers" label={t('admin.title')} />
      </div>
      <p className="text-sm text-muted">{t(mailEnabled ? 'admin.introMail' : 'admin.intro')}</p>
      <ErrorAlert error={error ?? users.error ?? invites.error ?? registration.error} />

      {shown ? (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 text-sm"
        >
          <p>{shown.text}</p>
          <code className="font-mono break-all" data-testid="created-link">
            {shown.url}
          </code>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                navigator.clipboard.writeText(shown.url).then(
                  () => {
                    toast(t('admin.copied'));
                  },
                  (caught: unknown) => {
                    setError(caught);
                  },
                );
              }}
            >
              {t('admin.copy')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setShown(null);
              }}
            >
              {t('admin.close')}
            </Button>
          </div>
        </div>
      ) : null}

      <section
        aria-labelledby="registration-title"
        className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-6"
      >
        <h2 id="registration-title" className="text-lg font-semibold">
          {t('admin.registration')}
        </h2>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={registration.data ?? false}
            disabled={registration.data === undefined}
            onChange={(event) => {
              const open = event.target.checked;
              act(async () => {
                queryClient.setQueryData(adminKeys.registration, await setRegistration(open));
              }, t('admin.registrationSaved'));
            }}
          />
          {t('admin.registrationOpen')}
        </label>
        <p className="text-sm text-muted">{t('admin.registrationHint')}</p>
      </section>

      <section
        aria-labelledby="invites-title"
        className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-6"
      >
        <h2 id="invites-title" className="text-lg font-semibold">
          {t('admin.invites')}
        </h2>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={roleId} className="text-sm font-medium">
              {t('admin.inviteRole')}
            </label>
            <select
              id={roleId}
              value={inviteRole}
              onChange={(event) => {
                setInviteRole(event.target.value === 'admin' ? 'admin' : 'user');
              }}
              className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
            >
              {USER_ROLES.map((role) => (
                <option key={role} value={role}>
                  {t(`admin.roles.${role}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={daysId} className="text-sm font-medium">
              {t('admin.inviteDays')}
            </label>
            <input
              id={daysId}
              type="number"
              min={1}
              max={INVITE_DAYS_MAX}
              value={inviteDays}
              aria-invalid={!daysValid}
              {...(daysValid ? {} : { 'aria-describedby': `${daysId}-hint` })}
              onChange={(event) => {
                setInviteDays(event.target.value);
              }}
              className="w-24 rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
            />
            {daysValid ? null : (
              <p id={`${daysId}-hint`} className="text-sm text-danger">
                {t('admin.inviteDaysInvalid', { max: INVITE_DAYS_MAX })}
              </p>
            )}
          </div>
          <Button
            disabled={!daysValid}
            onClick={() => {
              act(async () => {
                const link = await createInvite({ role: inviteRole, expiresInDays: days });
                setShown({
                  text: t('admin.inviteCreated', { time: time(link.expiresAt) }),
                  url: `${await serverOrigin()}${link.path}`,
                });
              });
            }}
          >
            {t('admin.createInvite')}
          </Button>
        </div>
        {invites.data?.length === 0 ? (
          <p className="text-sm text-muted">{t('admin.invitesNone')}</p>
        ) : null}
        {invites.data && invites.data.length > 0 ? (
          <ul aria-label={t('admin.invites')} className="flex flex-col gap-1 text-sm">
            {invites.data.map((invite) => (
              <li key={invite.id} className="flex flex-wrap items-center gap-x-3">
                {t('admin.inviteItem', {
                  role: t(`admin.roles.${invite.role}`),
                  time: time(invite.expiresAt),
                })}
                <button
                  type="button"
                  className="underline"
                  aria-label={t('admin.revokeLabel', { time: time(invite.expiresAt) })}
                  onClick={() => {
                    act(() => revokeInvite(invite.id), t('admin.revoked'));
                  }}
                >
                  {t('admin.revoke')}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section
        aria-labelledby="users-title"
        className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-6"
      >
        <h2 id="users-title" className="text-lg font-semibold">
          {t('admin.users')}
        </h2>
        <ul aria-label={t('admin.users')} className="flex flex-col gap-3">
          {users.data?.map((user) => (
            <li
              key={user.id}
              data-user={user.email}
              className="flex flex-col gap-2 rounded-md border border-border p-3 text-sm"
            >
              <div className="flex flex-wrap items-baseline gap-x-3">
                <span className="font-medium">
                  {user.email}{' '}
                  {user.id === me?.id ? <span className="text-muted">{t('admin.you')}</span> : null}
                </span>
                <span className="text-muted">
                  {t('admin.bookmarks', { count: user.bookmarks })}
                  {user.twoFactor ? ` · ${t('admin.twoFactor')}` : ''} ·{' '}
                  {user.lastSeenAt
                    ? t('admin.lastSeen', { time: time(user.lastSeenAt) })
                    : t('admin.neverSeen')}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <select
                  aria-label={t('admin.roleLabel', { email: user.email })}
                  value={user.role}
                  onChange={(event) => {
                    const role = event.target.value === 'admin' ? 'admin' : 'user';
                    act(() => setRole(user.id, role), t('admin.roleSaved'));
                  }}
                  className="rounded-md border border-border bg-surface px-2 py-1 text-sm"
                >
                  {USER_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {t(`admin.roles.${role}`)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="underline"
                  aria-label={t('admin.resetLinkLabel', { email: user.email })}
                  onClick={() => {
                    act(async () => {
                      const link = await createResetLink(user.id);
                      setShown({
                        text: t('admin.resetCreated', {
                          email: user.email,
                          time: time(link.expiresAt),
                        }),
                        url: `${await serverOrigin()}${link.path}`,
                      });
                    });
                  }}
                >
                  {t('admin.resetLink')}
                </button>
                {user.id !== me?.id ? (
                  <button
                    type="button"
                    className="text-danger underline"
                    aria-label={t('admin.deleteLabel', { email: user.email })}
                    onClick={() => {
                      setDeleting(user);
                    }}
                  >
                    {t('admin.delete')}
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <Dialog
        open={deleting !== null}
        onClose={closeDelete}
        title={t('admin.deleteLabel', { email: deleting?.email ?? '' })}
      >
        {deleting ? (
          <div className="flex flex-col gap-4">
            <p>{t('admin.deleteQuestion', { email: deleting.email })}</p>
            <div className={DIALOG_ACTIONS}>
              <Button variant="secondary" onClick={closeDelete}>
                {t('admin.cancel')}
              </Button>
              <Button
                className="bg-danger text-white"
                onClick={() => {
                  const { id, email } = deleting;
                  setDeleting(null);
                  act(() => deleteUser(id), t('admin.deleted', { email }));
                }}
              >
                {t('admin.deleteConfirm')}
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
