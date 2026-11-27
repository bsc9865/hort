import { MEMBER_ROLES, type MemberRole } from '@hort/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { collectionKeys } from '../api/collections.js';
import {
  addMember,
  membersQuery,
  removeMember,
  setMemberRole,
  sharingKeys,
} from '../api/sharing.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { useToast } from './Toast.js';

const roleOf = (value: string): MemberRole =>
  value === 'admin' ? 'admin' : value === 'editor' ? 'editor' : 'viewer';

/** Share a collection with other accounts of this instance (ADR 0043). */
export function CollectionMembers({ collectionId, name }: { collectionId: string; name: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const members = useQuery(membersQuery(collectionId));
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<MemberRole>('viewer');
  const [error, setError] = useState<unknown>(null);
  const emailId = useId();
  const roleId = useId();

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: sharingKeys.members(collectionId) }),
      queryClient.invalidateQueries({ queryKey: collectionKeys.all }),
    ]);
  const act = (work: () => Promise<unknown>, message: string) => {
    setError(null);
    work().then(
      async () => {
        await refresh();
        toast(message);
      },
      (caught: unknown) => {
        setError(caught);
      },
    );
  };

  return (
    <fieldset className="flex flex-col gap-3 rounded-md border border-border p-3">
      <legend className="px-1 text-sm font-medium">{t('members.title')}</legend>
      <p className="text-xs text-muted">{t('members.intro')}</p>
      <ErrorAlert error={error ?? members.error} />
      {members.data && members.data.length > 0 ? (
        <ul aria-label={t('members.listLabel', { name })} className="flex flex-col gap-2 text-sm">
          {members.data.map((member) => (
            <li key={member.userId} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 break-all">{member.email}</span>
              <select
                aria-label={t('members.roleLabel', { email: member.email })}
                value={member.role}
                onChange={(event) => {
                  act(
                    () => setMemberRole(collectionId, member.userId, roleOf(event.target.value)),
                    t('members.roleSaved'),
                  );
                }}
                className="rounded-md border border-border bg-surface px-2 py-1 text-sm"
              >
                {MEMBER_ROLES.map((value) => (
                  <option key={value} value={value}>
                    {t(`members.roles.${value}`)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="underline"
                aria-label={t('members.removeLabel', { email: member.email })}
                onClick={() => {
                  act(
                    () => removeMember(collectionId, member.userId),
                    t('members.removed', { email: member.email }),
                  );
                }}
              >
                {t('members.remove')}
              </button>
            </li>
          ))}
        </ul>
      ) : members.data ? (
        <p className="text-sm">{t('members.none')}</p>
      ) : null}
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-48 flex-1 flex-col gap-1">
          <label htmlFor={emailId} className="text-sm font-medium">
            {t('members.email')}
          </label>
          <input
            id={emailId}
            type="email"
            autoComplete="off"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
            className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={roleId} className="text-sm font-medium">
            {t('members.role')}
          </label>
          <select
            id={roleId}
            value={role}
            onChange={(event) => {
              setRole(roleOf(event.target.value));
            }}
            className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
          >
            {MEMBER_ROLES.map((value) => (
              <option key={value} value={value}>
                {t(`members.roles.${value}`)}
              </option>
            ))}
          </select>
        </div>
        <Button
          variant="secondary"
          disabled={email.trim() === ''}
          onClick={() => {
            const address = email.trim();
            act(
              async () => {
                await addMember(collectionId, { email: address, role });
                setEmail('');
              },
              t('members.added', { email: address }),
            );
          }}
        >
          {t('members.add')}
        </Button>
      </div>
      <p className="text-xs text-muted">{t('members.rolesHint')}</p>
    </fieldset>
  );
}
