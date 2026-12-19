import type { SharingSettings } from '@hort/shared';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { authKeys } from '../api/auth.js';
import { api, unwrap } from '../api/client.js';
import { ErrorAlert } from './ErrorAlert.js';
import { useToast } from './Toast.js';
import { HelpButton } from '../help/HelpButton.js';

const sharingQuery = queryOptions({
  queryKey: ['admin-sharing'] as const,
  queryFn: ({ signal }): Promise<SharingSettings> => unwrap(api.GET('/admin/sharing', { signal })),
});

/** Administrators: may people share by public link and publish feeds? (ADR 0082) */
export function SharingAdminSection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const settings = useQuery(sharingQuery);
  const save = useMutation({
    mutationFn: (body: SharingSettings) => unwrap(api.PUT('/admin/sharing', { body })),
    onError: () => {
      setDraft(null);
    },
    onSuccess: async (saved) => {
      queryClient.setQueryData(sharingQuery.queryKey, saved);
      await queryClient.invalidateQueries({ queryKey: authKeys.status });
      toast(t('sharing.saved'));
    },
  });
  // The box changes at once; a failed save puts it back.
  const [draft, setDraft] = useState<SharingSettings | null>(null);
  const data = draft ?? settings.data;
  if (!data) return null;
  const toggle = (key: keyof SharingSettings, value: boolean) => {
    const next = { ...data, [key]: value };
    setDraft(next);
    save.mutate(next);
  };
  return (
    <section
      aria-labelledby="sharing-admin-title"
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-6"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="sharing-admin-title" className="text-lg font-semibold">
          {t('sharing.adminTitle')}
        </h2>
        <HelpButton topic="adminSharing" label={t('sharing.adminTitle')} />
      </div>
      <p className="text-sm text-muted">{t('sharing.adminIntro')}</p>
      <ErrorAlert error={save.error} />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={data.publicLinks}
          disabled={save.isPending}
          onChange={(event) => {
            toggle('publicLinks', event.target.checked);
          }}
        />
        {t('sharing.publicLinks')}
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={data.publicFeeds}
          disabled={save.isPending}
          onChange={(event) => {
            toggle('publicFeeds', event.target.checked);
          }}
        />
        {t('sharing.publicFeeds')}
      </label>
    </section>
  );
}
