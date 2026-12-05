import { useTranslation } from 'react-i18next';
import { isDesktop } from '../lib/desktop.js';
import { dismissNotApplied, useOutbox, type NotApplied, type OutboxState } from '../lib/outbox.js';

const WHAT = {
  'bookmark.create': 'desktop.outbox.what.bookmark.create',
  'bookmark.update': 'desktop.outbox.what.bookmark.update',
  'bookmark.delete': 'desktop.outbox.what.bookmark.delete',
  'tag.create': 'desktop.outbox.what.tag.create',
  'tag.update': 'desktop.outbox.what.tag.update',
  'collection.create': 'desktop.outbox.what.collection.create',
  'collection.update': 'desktop.outbox.what.collection.update',
  'collection.delete': 'desktop.outbox.what.collection.delete',
  'tab.create': 'desktop.outbox.what.tab.create',
  'tab.update': 'desktop.outbox.what.tab.update',
  'tab.delete': 'desktop.outbox.what.tab.delete',
  'group.create': 'desktop.outbox.what.group.create',
  'group.update': 'desktop.outbox.what.group.update',
  'group.delete': 'desktop.outbox.what.group.delete',
  'item.create': 'desktop.outbox.what.item.create',
  'item.update': 'desktop.outbox.what.item.update',
  'item.delete': 'desktop.outbox.what.item.delete',
  'cockpit.move': 'desktop.outbox.what.cockpit.move',
} as const;

/** Desktop app (ADR 0086): changes waiting for the server, and those it did not take. */
export function OutboxBanner() {
  if (!isDesktop) return null;
  return <Outbox />;
}

function Outbox() {
  const outbox = useOutbox();
  return <OutboxNotice outbox={outbox} onDismiss={dismissNotApplied} />;
}

export function OutboxNotice({
  outbox,
  onDismiss,
}: {
  outbox: OutboxState;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const describe = (entry: NotApplied) => {
    const kind = `${entry.entity}.${entry.action}`;
    const what = kind in WHAT ? t(WHAT[kind as keyof typeof WHAT]) : entry.entity;
    const reason =
      entry.code === 'NOT_FOUND'
        ? t('desktop.outbox.reasonDeleted')
        : t('desktop.outbox.reasonOther', { code: entry.code });
    return entry.name
      ? t('desktop.outbox.item', { what, name: entry.name, reason })
      : t('desktop.outbox.itemNoName', { what, reason });
  };
  return (
    <>
      {outbox.pending.length > 0 ? (
        <p
          role="status"
          className="pointer-events-auto rounded-md border border-border bg-surface px-3 py-2 text-sm shadow"
        >
          {t('desktop.outbox.pending', { count: outbox.pending.length })}
        </p>
      ) : null}
      {outbox.notApplied.length > 0 ? (
        <div
          role="alert"
          className="pointer-events-auto flex max-w-xl flex-col gap-2 rounded-md border border-danger bg-surface px-3 py-2 text-sm shadow"
        >
          <p className="font-medium">
            {t('desktop.outbox.notAppliedTitle', { count: outbox.notApplied.length })}
          </p>
          <ul className="list-disc pl-5">
            {outbox.notApplied.map((entry) => (
              <li key={entry.key}>{describe(entry)}</li>
            ))}
          </ul>
          <button
            type="button"
            onClick={onDismiss}
            className="self-end rounded-md bg-accent px-3 py-1 font-medium text-accent-fg"
          >
            {t('desktop.outbox.dismiss')}
          </button>
        </div>
      ) : null}
    </>
  );
}
