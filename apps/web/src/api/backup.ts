import type { BackupStatus, UpdateBackupSettings } from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from './client.js';

export const backupKeys = { status: ['admin', 'backup'] as const };

/** Backup state; polls while a backup runs. */
export const backupStatusQuery = queryOptions({
  queryKey: backupKeys.status,
  queryFn: (): Promise<BackupStatus> => unwrap(api.GET('/admin/backup')),
  refetchInterval: (query) => (query.state.data?.running ? 2000 : false),
});

/** Omitted secrets keep the stored ones (the API never sends them back). */
export function saveBackupSettings(settings: UpdateBackupSettings): Promise<BackupStatus> {
  const { password, ...webdav } = settings.webdav;
  const { secretAccessKey, ...s3 } = settings.s3;
  const body = {
    ...settings,
    webdav: password === undefined ? webdav : { ...webdav, password },
    s3: secretAccessKey === undefined ? s3 : { ...s3, secretAccessKey },
  };
  return unwrap(api.PUT('/admin/backup', { body }));
}

export function runBackupNow(): Promise<BackupStatus> {
  return unwrap(api.POST('/admin/backup/run'));
}

export const backupDownloadUrl = (name: string) =>
  `/api/admin/backup/files/${encodeURIComponent(name)}`;
