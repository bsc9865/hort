import { WEBHOOK_EVENTS, type Webhook, type WebhookEvent } from '@hort/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  createWebhook,
  deleteWebhook,
  deliveriesQuery,
  rotateSecret,
  sendTest,
  updateWebhook,
  webhookKeys,
  webhooksQuery,
} from '../api/webhooks.js';
import { formString } from '../lib/form.js';
import { validateRequired } from '../lib/validation.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { TextField } from './TextField.js';
import { useToast } from './Toast.js';

/** Settings section: outgoing webhooks with signing secret, test ping and delivery log (ADR 0041). */
export function WebhooksSection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const hooks = useQuery(webhooksQuery);
  const [creating, setCreating] = useState(false);
  const [secret, setSecret] = useState<{ name: string; secret: string } | null>(null);
  // Only the list: a deleted webhook's delivery log must not be fetched again (404).
  const refresh = () => queryClient.invalidateQueries({ queryKey: webhookKeys.list() });

  return (
    <section
      aria-labelledby="webhooks-title"
      className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-6"
    >
      <h2 id="webhooks-title" className="text-lg font-semibold">
        {t('webhooks.title')}
      </h2>
      <p className="text-sm text-muted">{t('webhooks.intro')}</p>
      <a href="/api-docs#post-webhooks" className="self-start text-sm underline">
        {t('webhooks.docs')}
      </a>
      <ErrorAlert error={hooks.error} />
      {secret ? (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-md border border-border bg-bg p-3 text-sm"
        >
          <p className="font-medium">{t('webhooks.secretTitle', { name: secret.name })}</p>
          <p>{t('webhooks.secretHint')}</p>
          <code className="font-mono break-all" data-testid="webhook-secret">
            {secret.secret}
          </code>
          <Button
            variant="secondary"
            className="self-start"
            onClick={() => {
              setSecret(null);
            }}
          >
            {t('webhooks.secretDone')}
          </Button>
        </div>
      ) : null}
      {hooks.data && hooks.data.length > 0 ? (
        <ul aria-label={t('webhooks.listLabel')} className="flex flex-col gap-3">
          {hooks.data.map((hook) => (
            <WebhookItem
              key={hook.id}
              hook={hook}
              onChanged={refresh}
              onSecret={(value) => {
                setSecret({ name: hook.name, secret: value });
              }}
            />
          ))}
        </ul>
      ) : hooks.data ? (
        <p className="text-sm">{t('webhooks.none')}</p>
      ) : null}
      {creating ? (
        <WebhookForm
          onDone={async (created) => {
            setCreating(false);
            if (created) {
              setSecret({ name: created.name, secret: created.secret });
              await refresh();
            }
          }}
        />
      ) : (
        <Button
          className="self-start"
          onClick={() => {
            setCreating(true);
          }}
        >
          {t('webhooks.new')}
        </Button>
      )}
    </section>
  );
}

function EventChoices({
  value,
  onChange,
}: {
  value: WebhookEvent[];
  onChange: (events: WebhookEvent[]) => void;
}) {
  const { t } = useTranslation();
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-sm font-medium">{t('webhooks.events')}</legend>
      {WEBHOOK_EVENTS.map((event) => (
        <label key={event} className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={value.includes(event)}
            onChange={(e) => {
              onChange(e.target.checked ? [...value, event] : value.filter((v) => v !== event));
            }}
          />
          {t(`webhooks.eventNames.${event}`)}{' '}
          <code className="font-mono text-xs text-muted">{event}</code>
        </label>
      ))}
    </fieldset>
  );
}

function WebhookForm({
  hook,
  onDone,
}: {
  hook?: Webhook;
  onDone: (created: { name: string; secret: string } | null) => Promise<void> | void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const [events, setEvents] = useState<WebhookEvent[]>(hook?.events ?? [...WEBHOOK_EVENTS]);
  const [errors, setErrors] = useState<{
    name?: string | undefined;
    url?: string | undefined;
    events?: string | undefined;
  }>({});
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = formString(data, 'name').trim();
    const url = formString(data, 'url').trim();
    const next = {
      name: validateRequired(name, t),
      url:
        validateRequired(url, t) ??
        (/^https?:\/\//i.test(url) ? undefined : t('webhooks.urlInvalid')),
      events: events.length === 0 ? t('webhooks.eventsRequired') : undefined,
    };
    setErrors(next);
    if (next.name || next.url || next.events) return;
    setBusy(true);
    setError(null);
    const request = hook
      ? updateWebhook(hook.id, { name, url, events }).then(async () => {
          toast(t('webhooks.saved'));
          await onDone(null);
        })
      : createWebhook({ name, url, events }).then(async (created) => {
          toast(t('webhooks.created'));
          await onDone(created);
        });
    request.catch((caught: unknown) => {
      setBusy(false);
      setError(caught);
    });
  };

  return (
    <form
      noValidate
      onSubmit={onSubmit}
      aria-label={hook ? t('webhooks.editLabel', { name: hook.name }) : t('webhooks.new')}
      className="flex flex-col gap-3 rounded-md border border-border p-3"
    >
      <ErrorAlert error={error} />
      <TextField
        label={t('webhooks.name')}
        name="name"
        defaultValue={hook?.name ?? ''}
        required
        error={errors.name}
      />
      <TextField
        label={t('webhooks.url')}
        name="url"
        type="url"
        hint={t('webhooks.urlHint')}
        defaultValue={hook?.url ?? ''}
        required
        error={errors.url}
      />
      <EventChoices value={events} onChange={setEvents} />
      {errors.events ? <p className="text-sm text-danger">{errors.events}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {hook ? t('webhooks.save') : t('webhooks.create')}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            void onDone(null);
          }}
        >
          {t('webhooks.cancel')}
        </Button>
      </div>
    </form>
  );
}

function WebhookItem({
  hook,
  onChanged,
  onSecret,
}: {
  hook: Webhook;
  onChanged: () => Promise<unknown>;
  onSecret: (secret: string) => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const act = (work: () => Promise<unknown>, message?: string) => {
    setError(null);
    work().then(
      async () => {
        await onChanged();
        if (message) toast(message);
      },
      (caught: unknown) => {
        setError(caught);
      },
    );
  };

  if (editing) {
    return (
      <li>
        <WebhookForm
          hook={hook}
          onDone={async () => {
            setEditing(false);
            await onChanged();
          }}
        />
      </li>
    );
  }
  const state = !hook.enabled
    ? hook.disabledReason === 'failures'
      ? t('webhooks.offFailures')
      : t('webhooks.off')
    : hook.lastStatus === 'failed'
      ? t('webhooks.lastFailed', { count: hook.consecutiveFailures })
      : hook.lastStatus === 'ok'
        ? t('webhooks.lastOk')
        : t('webhooks.on');
  return (
    <li
      className="flex flex-col gap-2 rounded-md border border-border p-3 text-sm"
      data-webhook={hook.name}
    >
      <div className="flex flex-wrap items-baseline gap-x-3">
        <span className="font-medium">{hook.name}</span>
        <code className="font-mono text-xs break-all text-muted">{hook.url}</code>
      </div>
      <p>
        {hook.events.map((event) => t(`webhooks.eventNames.${event}`)).join(', ')} · {state}
      </p>
      <ErrorAlert error={error} />
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        <button
          type="button"
          className="underline"
          aria-label={t('webhooks.testLabel', { name: hook.name })}
          onClick={() => {
            setShowLog(true);
            act(async () => {
              await sendTest(hook.id);
              await queryClient.invalidateQueries({ queryKey: webhookKeys.deliveries(hook.id) });
            }, t('webhooks.tested'));
          }}
        >
          {t('webhooks.test')}
        </button>
        <button
          type="button"
          className="underline"
          aria-expanded={showLog}
          aria-label={t('webhooks.logLabel', { name: hook.name })}
          onClick={() => {
            setShowLog(!showLog);
          }}
        >
          {t('webhooks.log')}
        </button>
        <button
          type="button"
          className="underline"
          aria-label={t('webhooks.editLabel', { name: hook.name })}
          onClick={() => {
            setEditing(true);
          }}
        >
          {t('webhooks.edit')}
        </button>
        <button
          type="button"
          className="underline"
          aria-label={
            hook.enabled
              ? t('webhooks.turnOffLabel', { name: hook.name })
              : t('webhooks.turnOnLabel', { name: hook.name })
          }
          onClick={() => {
            act(() => updateWebhook(hook.id, { enabled: !hook.enabled }));
          }}
        >
          {hook.enabled ? t('webhooks.turnOff') : t('webhooks.turnOn')}
        </button>
        <button
          type="button"
          className="underline"
          aria-label={t('webhooks.rotateLabel', { name: hook.name })}
          onClick={() => {
            act(async () => {
              onSecret((await rotateSecret(hook.id)).secret);
            });
          }}
        >
          {t('webhooks.rotate')}
        </button>
        <button
          type="button"
          className="text-danger underline"
          aria-label={t('webhooks.deleteLabel', { name: hook.name })}
          onClick={() => {
            setShowLog(false);
            act(
              async () => {
                await deleteWebhook(hook.id);
                queryClient.removeQueries({ queryKey: webhookKeys.deliveries(hook.id) });
              },
              t('webhooks.deleted', { name: hook.name }),
            );
          }}
        >
          {t('webhooks.delete')}
        </button>
      </div>
      {showLog ? <DeliveryLog id={hook.id} name={hook.name} /> : null}
    </li>
  );
}

function DeliveryLog({ id, name }: { id: string; name: string }) {
  const { t, i18n } = useTranslation();
  const log = useQuery(deliveriesQuery(id));
  const time = (value: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'short', timeStyle: 'medium' }).format(
      new Date(value),
    );
  if (log.error) return <ErrorAlert error={log.error} />;
  if (!log.data) return null;
  if (log.data.length === 0) return <p className="text-muted">{t('webhooks.noDeliveries')}</p>;
  return (
    <table className="w-full text-left text-xs">
      <caption className="sr-only">{t('webhooks.logCaption', { name })}</caption>
      <thead className="text-muted">
        <tr>
          <th className="py-1 pr-2 font-medium">{t('webhooks.time')}</th>
          <th className="py-1 pr-2 font-medium">{t('webhooks.event')}</th>
          <th className="py-1 pr-2 font-medium">{t('webhooks.result')}</th>
        </tr>
      </thead>
      <tbody>
        {log.data.map((delivery) => (
          <tr key={delivery.id} className="border-t border-border align-top">
            <td className="py-1 pr-2">{time(delivery.createdAt)}</td>
            <td className="py-1 pr-2 font-mono">{delivery.event}</td>
            <td className={`py-1 pr-2 ${delivery.status === 'failed' ? 'text-danger' : ''}`}>
              {t(`webhooks.status.${delivery.status}`)}
              {delivery.httpStatus !== null ? ` · HTTP ${String(delivery.httpStatus)}` : ''}
              {delivery.error && delivery.status !== 'ok' ? ` · ${delivery.error}` : ''}
              {delivery.durationMs !== null ? ` · ${String(delivery.durationMs)} ms` : ''}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
