import {
  BACKUP_TARGETS,
  type BackupSettings,
  type BackupStatus,
  type BackupTarget,
  type UpdateBackupSettings,
} from '@hort/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type ReactNode, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { formatBytes } from '../api/archive.js';
import {
  backupDownloadUrl,
  backupKeys,
  backupStatusQuery,
  runBackupNow,
  saveBackupSettings,
} from '../api/backup.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { TextField } from './TextField.js';
import { useToast } from './Toast.js';

/** Form state: the API settings plus new secrets typed in (empty = keep the stored one). */
interface Draft {
  settings: BackupSettings;
  password: string;
  secretAccessKey: string;
}

const control = 'rounded-md border border-border bg-surface px-2 py-1.5 text-sm';

function Select({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        className={control}
      >
        {children}
      </select>
    </div>
  );
}

/** Settings section for administrators: automatic backups (ADR 0039). */
export function BackupSection() {
  const { t } = useTranslation();
  const status = useQuery(backupStatusQuery);
  return (
    <section
      aria-labelledby="backup-title"
      className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-6"
    >
      <h2 id="backup-title" className="text-lg font-semibold">
        {t('backup.title')}
      </h2>
      <p className="text-sm text-muted">{t('backup.intro')}</p>
      <ErrorAlert error={status.error} />
      {status.data ? <BackupForm status={status.data} /> : null}
    </section>
  );
}

function BackupForm({ status }: { status: BackupStatus }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState<Draft>({
    settings: status.settings,
    password: '',
    secretAccessKey: '',
  });
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const s = draft.settings;
  const set = (patch: Partial<BackupSettings>) => {
    setDraft((current) => ({ ...current, settings: { ...current.settings, ...patch } }));
  };
  const formatTime = (value: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(value),
    );
  const weekdays = Array.from({ length: 7 }, (_, day) =>
    new Intl.DateTimeFormat(i18n.language, { weekday: 'long' }).format(
      new Date(Date.UTC(2026, 5, 7 + day, 12)),
    ),
  );

  const update = (next: BackupStatus) => {
    queryClient.setQueryData(backupKeys.status, next);
  };

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { hasPassword: _p, ...webdav } = s.webdav;
    const { hasSecretAccessKey: _k, ...s3 } = s.s3;
    const body: UpdateBackupSettings = {
      ...s,
      webdav: draft.password ? { ...webdav, password: draft.password } : webdav,
      s3: draft.secretAccessKey ? { ...s3, secretAccessKey: draft.secretAccessKey } : s3,
    };
    setBusy(true);
    setError(null);
    saveBackupSettings(body).then(
      (next) => {
        setBusy(false);
        update(next);
        setDraft({ settings: next.settings, password: '', secretAccessKey: '' });
        toast(t('backup.saved'));
      },
      (caught: unknown) => {
        setBusy(false);
        setError(caught);
      },
    );
  };

  const runNow = () => {
    setError(null);
    runBackupNow().then(update, (caught: unknown) => {
      setError(caught);
    });
  };

  const last = status.lastRun;
  return (
    <>
      <div className="flex flex-col gap-1 text-sm" aria-live="polite">
        {status.running ? (
          <p>{t('backup.running')}</p>
        ) : last ? (
          last.ok ? (
            <p>
              {t('backup.lastOk', {
                time: formatTime(last.startedAt),
                size: formatBytes(last.size ?? 0, i18n.language),
                target: t(`backup.targets.${last.target}`),
              })}
            </p>
          ) : (
            <p className="text-danger">
              {t('backup.lastFailed', {
                time: formatTime(last.startedAt),
                error: last.error ?? '',
              })}
            </p>
          )
        ) : (
          <p>{t('backup.never')}</p>
        )}
        <p className="text-muted">
          {status.nextRunAt
            ? t('backup.next', { time: formatTime(status.nextRunAt) })
            : t('backup.off')}
        </p>
      </div>
      <Button variant="secondary" className="self-start" onClick={runNow} disabled={status.running}>
        {t('backup.runNow')}
      </Button>

      {status.localFiles.length > 0 ? (
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">{t('backup.files')}</h3>
          <ul aria-label={t('backup.files')} className="flex flex-col gap-1 text-sm">
            {status.localFiles.map((file) => (
              <li key={file.name} className="flex flex-wrap gap-x-3">
                <a href={backupDownloadUrl(file.name)} className="underline" download>
                  {formatTime(file.createdAt)}
                </a>
                <span className="text-muted">{formatBytes(file.size, i18n.language)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <form
        noValidate
        onSubmit={onSubmit}
        className="flex flex-col gap-4 border-t border-border pt-4"
      >
        <ErrorAlert
          error={error}
          fields={{
            hour: t('backup.hour'),
            weekday: t('backup.weekday'),
            keep: t('backup.keep'),
            'local.path': t('backup.localPath'),
            'webdav.url': t('backup.webdavUrl'),
            'webdav.username': t('backup.username'),
            'webdav.password': t('backup.password'),
            's3.endpoint': t('backup.s3Endpoint'),
            's3.bucket': t('backup.s3Bucket'),
            's3.region': t('backup.s3Region'),
            's3.prefix': t('backup.s3Prefix'),
            's3.accessKeyId': t('backup.s3AccessKey'),
            's3.secretAccessKey': t('backup.s3SecretKey'),
          }}
        />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={s.enabled}
            onChange={(event) => {
              set({ enabled: event.target.checked });
            }}
          />
          {t('backup.enabled')}
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label={t('backup.frequency')}
            value={s.frequency}
            onChange={(value) => {
              set({ frequency: value === 'weekly' ? 'weekly' : 'daily' });
            }}
          >
            <option value="daily">{t('backup.daily')}</option>
            <option value="weekly">{t('backup.weekly')}</option>
          </Select>
          {s.frequency === 'weekly' ? (
            <Select
              label={t('backup.weekday')}
              value={s.weekday}
              onChange={(value) => {
                set({ weekday: Number(value) });
              }}
            >
              {weekdays.map((name, day) => (
                <option key={name} value={day}>
                  {name}
                </option>
              ))}
            </Select>
          ) : null}
          <Select
            label={t('backup.hour')}
            value={s.hour}
            onChange={(value) => {
              set({ hour: Number(value) });
            }}
          >
            {Array.from({ length: 24 }, (_, hour) => (
              <option key={hour} value={hour}>
                {`${String(hour).padStart(2, '0')}:00`}
              </option>
            ))}
          </Select>
          <TextField
            label={t('backup.keep')}
            type="number"
            min={1}
            max={365}
            value={s.keep}
            onChange={(event) => {
              set({ keep: Math.min(365, Math.max(1, Number(event.target.value) || 1)) });
            }}
          />
        </div>
        <p className="text-xs text-muted">{t('backup.timeZoneHint')}</p>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">{t('backup.target')}</legend>
          {BACKUP_TARGETS.map((target: BackupTarget) => (
            <label key={target} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="backup-target"
                checked={s.target === target}
                onChange={() => {
                  set({ target });
                }}
              />
              {t(`backup.targets.${target}`)}
            </label>
          ))}
        </fieldset>

        {s.target === 'local' ? (
          <TextField
            label={t('backup.localPath')}
            hint={t('backup.localPathHint')}
            value={s.local.path}
            onChange={(event) => {
              set({ local: { path: event.target.value } });
            }}
          />
        ) : null}
        {s.target === 'webdav' ? (
          <>
            <TextField
              label={t('backup.webdavUrl')}
              hint={t('backup.webdavUrlHint')}
              type="url"
              value={s.webdav.url}
              onChange={(event) => {
                set({ webdav: { ...s.webdav, url: event.target.value } });
              }}
            />
            <TextField
              label={t('backup.username')}
              autoComplete="off"
              value={s.webdav.username}
              onChange={(event) => {
                set({ webdav: { ...s.webdav, username: event.target.value } });
              }}
            />
            <TextField
              label={t('backup.password')}
              type="password"
              autoComplete="new-password"
              hint={s.webdav.hasPassword ? t('backup.secretKept') : undefined}
              value={draft.password}
              onChange={(event) => {
                setDraft((current) => ({ ...current, password: event.target.value }));
              }}
            />
          </>
        ) : null}
        {s.target === 's3' ? (
          <>
            <TextField
              label={t('backup.s3Endpoint')}
              hint={t('backup.s3EndpointHint')}
              type="url"
              value={s.s3.endpoint}
              onChange={(event) => {
                set({ s3: { ...s.s3, endpoint: event.target.value } });
              }}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label={t('backup.s3Bucket')}
                value={s.s3.bucket}
                onChange={(event) => {
                  set({ s3: { ...s.s3, bucket: event.target.value } });
                }}
              />
              <TextField
                label={t('backup.s3Region')}
                placeholder="us-east-1"
                value={s.s3.region}
                onChange={(event) => {
                  set({ s3: { ...s.s3, region: event.target.value } });
                }}
              />
            </div>
            <TextField
              label={t('backup.s3Prefix')}
              value={s.s3.prefix}
              onChange={(event) => {
                set({ s3: { ...s.s3, prefix: event.target.value } });
              }}
            />
            <TextField
              label={t('backup.s3AccessKey')}
              autoComplete="off"
              value={s.s3.accessKeyId}
              onChange={(event) => {
                set({ s3: { ...s.s3, accessKeyId: event.target.value } });
              }}
            />
            <TextField
              label={t('backup.s3SecretKey')}
              type="password"
              autoComplete="new-password"
              hint={s.s3.hasSecretAccessKey ? t('backup.secretKept') : undefined}
              value={draft.secretAccessKey}
              onChange={(event) => {
                setDraft((current) => ({ ...current, secretAccessKey: event.target.value }));
              }}
            />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={s.s3.pathStyle}
                onChange={(event) => {
                  set({ s3: { ...s.s3, pathStyle: event.target.checked } });
                }}
              />
              {t('backup.s3PathStyle')}
            </label>
          </>
        ) : null}
        <Button type="submit" className="self-start" disabled={busy}>
          {t('backup.save')}
        </Button>
      </form>
    </>
  );
}
