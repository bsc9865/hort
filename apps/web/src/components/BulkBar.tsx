import { BULK_IDS_MAX, type BulkAction } from '@hort/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys, bulkAction, undoBulk, type LibraryView } from '../api/bookmarks.js';
import { collectionKeys, collectionsQuery, isSmartList } from '../api/collections.js';
import { dashboardKeys } from '../api/dashboard.js';
import { tagKeys } from '../api/tags.js';
import { AddToCockpitForm } from './AddToCockpitForm.js';
import { Button } from './Button.js';
import { Dialog, DIALOG_ACTIONS } from './Dialog.js';
import { CollectionSelect } from './CollectionSelect.js';
import { ErrorAlert } from './ErrorAlert.js';
import { TagInput } from './TagInput.js';
import { useToast } from './Toast.js';

type DoneKey =
  | 'bulk.doneAddTags'
  | 'bulk.doneRemoveTags'
  | 'bulk.doneSetTags'
  | 'bulk.doneMove'
  | 'bulk.doneAddToCollection'
  | 'bulk.doneCatalog'
  | 'bulk.doneLibrary'
  | 'bulk.doneRestore'
  | 'bulk.doneReadState'
  | 'bulk.doneAddToGroup'
  | 'bulk.doneTrash'
  | 'bulk.doneDeleted';

function doneMessage(action: BulkAction, view: LibraryView): DoneKey {
  switch (action.type) {
    case 'addTags':
      return 'bulk.doneAddTags';
    case 'removeTags':
      return 'bulk.doneRemoveTags';
    case 'setTags':
      return 'bulk.doneSetTags';
    case 'move':
      return 'bulk.doneMove';
    case 'addToCollection':
      return 'bulk.doneAddToCollection';
    case 'setStatus':
      if (view === 'trash') return 'bulk.doneRestore';
      return action.status === 'catalog' ? 'bulk.doneCatalog' : 'bulk.doneLibrary';
    case 'setReadState':
      return 'bulk.doneReadState';
    case 'addToGroup':
      return 'bulk.doneAddToGroup';
    case 'trash':
      return 'bulk.doneTrash';
    case 'deleteForever':
      return 'bulk.doneDeleted';
  }
}

interface BulkBarProps {
  view: LibraryView;
  /** Selected bookmark ids (only ones currently listed). */
  selected: string[];
  /** Number of listed (loaded) bookmarks. */
  loaded: number;
  /** Bookmarks in the whole view (all pages); null when unknown. */
  total?: number | null;
  onSelectAll: () => void;
  /** Loads the remaining pages (up to BULK_IDS_MAX) and selects everything in the view. */
  onSelectEverything?: () => Promise<void>;
  onSelectNone: () => void;
  onFinish: () => void;
}

/** Toolbar shown while selecting bookmarks: one action for all selected, with undo (ADR 0027). */
export function BulkBar({
  view,
  selected,
  loaded,
  total = null,
  onSelectAll,
  onSelectEverything,
  onSelectNone,
  onFinish,
}: BulkBarProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [loadingAll, setLoadingAll] = useState(false);
  const [dialog, setDialog] = useState<'tags' | 'move' | 'readState' | 'cockpit' | 'delete' | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const closeDialog = useCallback(() => {
    setDialog(null);
  }, []);
  const count = selected.length;

  const refresh = () =>
    Promise.all(
      [bookmarkKeys.all, dashboardKeys.all, collectionKeys.all, tagKeys.all].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );

  /** Runs an action and reports it with an undo button; throws when it failed. */
  const perform = async (action: BulkAction) => {
    const result = await bulkAction(selected, action);
    onSelectNone();
    await refresh();
    if (result.affected === 0) {
      toast(t('bulk.nothingChanged'));
    } else if (result.operationId) {
      const { operationId } = result;
      toast(t(doneMessage(action, view), { count: result.affected }), {
        action: {
          label: t('bookmarks.undo'),
          onClick: () => {
            undoBulk(operationId).then(
              async (restored) => {
                await refresh();
                toast(t('bulk.undone', { count: restored }));
              },
              (caught: unknown) => {
                setError(caught);
              },
            );
          },
        },
      });
    } else {
      toast(t(doneMessage(action, view), { count: result.affected }));
    }
  };

  /** Runs an action; returns false when it failed (the dialog then stays open). */
  const run = async (action: BulkAction): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await perform(action);
      return true;
    } catch (caught) {
      setError(caught);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const runFromBar = (action: BulkAction) => {
    void run(action);
  };
  const runFromDialog = async (action: BulkAction) => {
    if (await run(action)) closeDialog();
  };

  const disabled = busy || count === 0;
  const actionClass = 'px-3 py-1.5 text-sm whitespace-nowrap';

  return (
    <>
      <section
        aria-label={t('bulk.toolbarLabel')}
        className="sticky top-0 z-10 flex flex-col gap-2 rounded-lg border border-border bg-surface p-3 shadow-sm"
      >
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="mr-auto text-sm font-medium">
            {t('bulk.selected', { count })}
          </p>
          <Button
            variant="ghost"
            className={actionClass}
            disabled={loaded === 0}
            onClick={count === loaded ? onSelectNone : onSelectAll}
          >
            {count === loaded && loaded > 0
              ? t('bulk.selectNone')
              : t('bulk.selectAll', { count: loaded })}
          </Button>
          {/* Everything loaded is selected, but the view holds more: offer all of it. */}
          {onSelectEverything && count === loaded && total !== null && total > loaded ? (
            <Button
              variant="ghost"
              className={actionClass}
              disabled={loadingAll || loaded >= BULK_IDS_MAX}
              onClick={() => {
                setLoadingAll(true);
                void onSelectEverything().finally(() => {
                  setLoadingAll(false);
                });
              }}
            >
              {loadingAll
                ? t('bulk.selectingEverything')
                : total > BULK_IDS_MAX
                  ? t('bulk.selectFirst', { count: BULK_IDS_MAX })
                  : t('bulk.selectEverything', { count: total })}
            </Button>
          ) : null}
          <Button variant="secondary" className={actionClass} onClick={onFinish}>
            {t('bulk.done')}
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          {view === 'trash' ? (
            <>
              <Button
                variant="secondary"
                className={actionClass}
                disabled={disabled}
                onClick={() => {
                  runFromBar({ type: 'setStatus', status: 'active' });
                }}
              >
                {t('bulk.restore')}
              </Button>
              <Button
                variant="secondary"
                className={`${actionClass} text-danger`}
                disabled={disabled}
                aria-haspopup="dialog"
                onClick={() => {
                  setDialog('delete');
                }}
              >
                {t('bulk.deleteForever')}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="secondary"
                className={actionClass}
                disabled={disabled}
                aria-haspopup="dialog"
                onClick={() => {
                  setDialog('tags');
                }}
              >
                {t('bulk.tags')}
              </Button>
              <Button
                variant="secondary"
                className={actionClass}
                disabled={disabled}
                aria-haspopup="dialog"
                onClick={() => {
                  setDialog('move');
                }}
              >
                {t('bulk.move')}
              </Button>
              <Button
                variant="secondary"
                className={actionClass}
                disabled={disabled}
                aria-haspopup="dialog"
                onClick={() => {
                  setDialog('readState');
                }}
              >
                {t('bulk.readState')}
              </Button>
              <Button
                variant="secondary"
                className={actionClass}
                disabled={disabled}
                aria-haspopup="dialog"
                onClick={() => {
                  setError(null);
                  setDialog('cockpit');
                }}
              >
                {t('bulk.toCockpit')}
              </Button>
              <Button
                variant="secondary"
                className={actionClass}
                disabled={disabled}
                onClick={() => {
                  runFromBar({
                    type: 'setStatus',
                    status: view === 'catalog' ? 'active' : 'catalog',
                  });
                }}
              >
                {view === 'catalog' ? t('bulk.toLibrary') : t('bulk.toCatalog')}
              </Button>
              <Button
                variant="secondary"
                className={actionClass}
                disabled={disabled}
                onClick={() => {
                  runFromBar({ type: 'trash' });
                }}
              >
                {t('bulk.trash')}
              </Button>
            </>
          )}
        </div>
        {dialog === null ? <ErrorAlert error={error} /> : null}
      </section>

      <Dialog open={dialog === 'tags'} onClose={closeDialog} title={t('bulk.tagsTitle', { count })}>
        <TagsForm busy={busy} error={error} onCancel={closeDialog} onSubmit={runFromDialog} />
      </Dialog>
      <Dialog open={dialog === 'move'} onClose={closeDialog} title={t('bulk.moveTitle', { count })}>
        <MoveForm busy={busy} error={error} onCancel={closeDialog} onSubmit={runFromDialog} />
      </Dialog>
      <Dialog
        open={dialog === 'readState'}
        onClose={closeDialog}
        title={t('bulk.readStateTitle', { count })}
      >
        <ReadStateForm busy={busy} error={error} onCancel={closeDialog} onSubmit={runFromDialog} />
      </Dialog>
      <Dialog
        open={dialog === 'cockpit'}
        onClose={closeDialog}
        title={t('bulk.cockpitTitle', { count })}
      >
        <p className="text-sm text-muted">{t('bulk.cockpitHint')}</p>
        {/* The form shows its own errors; on success the selection is gone. */}
        <AddToCockpitForm
          place={(groupId) => perform({ type: 'addToGroup', groupId })}
          onAdded={closeDialog}
          onCancel={closeDialog}
        />
      </Dialog>
      <Dialog
        open={dialog === 'delete'}
        onClose={closeDialog}
        title={t('bulk.deleteTitle', { count })}
      >
        <p>{t('bulk.deleteText')}</p>
        <ErrorAlert error={error} />
        <div className={DIALOG_ACTIONS}>
          <Button variant="secondary" onClick={closeDialog}>
            {t('bulk.cancel')}
          </Button>
          <Button
            className="bg-danger text-bg"
            disabled={busy}
            onClick={() => {
              void runFromDialog({ type: 'deleteForever' });
            }}
          >
            {t('bulk.deleteForever')}
          </Button>
        </div>
      </Dialog>
    </>
  );
}

interface FormProps {
  busy: boolean;
  error: unknown;
  onCancel: () => void;
  onSubmit: (action: BulkAction) => Promise<void>;
}

function TagsForm({ busy, error, onCancel, onSubmit }: FormProps) {
  const { t } = useTranslation();
  const hintId = useId();
  const [mode, setMode] = useState<'addTags' | 'removeTags' | 'setTags'>('addTags');
  const [tags, setTags] = useState<string[]>([]);
  const labels = {
    addTags: t('bulk.tagModeAdd'),
    removeTags: t('bulk.tagModeRemove'),
    setTags: t('bulk.tagModeSet'),
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        void onSubmit({ type: mode, tags });
      }}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t('bulk.mode')}</legend>
        {(['addTags', 'removeTags', 'setTags'] as const).map((value) => (
          <label key={value} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="bulk-tag-mode"
              value={value}
              checked={mode === value}
              {...(value === 'setTags' ? { 'aria-describedby': hintId } : {})}
              onChange={() => {
                setMode(value);
              }}
            />
            {labels[value]}
          </label>
        ))}
        <p id={hintId} className="text-xs text-muted">
          {t('bulk.tagModeSetHint')}
        </p>
      </fieldset>
      {/* Suggestions in the flow: an overlay would cover the dialog buttons. */}
      <TagInput value={tags} onChange={setTags} inlineSuggestions />
      <ErrorAlert error={error} />
      <div className={DIALOG_ACTIONS}>
        <Button variant="secondary" onClick={onCancel}>
          {t('bulk.cancel')}
        </Button>
        <Button type="submit" disabled={busy || (mode !== 'setTags' && tags.length === 0)}>
          {t('bulk.apply')}
        </Button>
      </div>
    </form>
  );
}

const READ_STATES = ['unread', 'reading', 'read'] as const;

function ReadStateForm({ busy, error, onCancel, onSubmit }: FormProps) {
  const { t } = useTranslation();
  const [readState, setReadState] = useState<(typeof READ_STATES)[number]>('read');

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        void onSubmit({ type: 'setReadState', readState });
      }}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t('filters.readState')}</legend>
        {READ_STATES.map((value) => (
          <label key={value} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="bulk-read-state"
              value={value}
              checked={readState === value}
              onChange={() => {
                setReadState(value);
              }}
            />
            {t(`filters.readStates.${value}`)}
          </label>
        ))}
      </fieldset>
      <ErrorAlert error={error} />
      <div className={DIALOG_ACTIONS}>
        <Button variant="secondary" onClick={onCancel}>
          {t('bulk.cancel')}
        </Button>
        <Button type="submit" disabled={busy}>
          {t('bulk.apply')}
        </Button>
      </div>
    </form>
  );
}

function MoveForm({ busy, error, onCancel, onSubmit }: FormProps) {
  const { t } = useTranslation();
  const all = useQuery(collectionsQuery).data ?? [];
  const collections = all.filter((c) => !isSmartList(c));
  const [mode, setMode] = useState<'move' | 'addToCollection'>('move');
  const [target, setTarget] = useState<string | null>(null);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        void onSubmit(
          mode === 'move'
            ? { type: 'move', collectionId: target }
            : { type: 'addToCollection', collectionId: target ?? '' },
        );
      }}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t('bulk.mode')}</legend>
        {(['move', 'addToCollection'] as const).map((value) => (
          <label key={value} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="bulk-move-mode"
              value={value}
              checked={mode === value}
              onChange={() => {
                setMode(value);
              }}
            />
            {value === 'move' ? t('bulk.moveModeMove') : t('bulk.moveModeAdd')}
          </label>
        ))}
      </fieldset>
      <CollectionSelect
        label={t('bulk.collection')}
        value={target}
        onChange={setTarget}
        collections={collections}
        countFrom={all}
        // "No collection" only makes sense for moving: it takes the bookmarks out of all.
        {...(mode === 'move' ? { noneLabel: t('bulk.noCollection') } : {})}
      />
      <ErrorAlert error={error} />
      <div className={DIALOG_ACTIONS}>
        <Button variant="secondary" onClick={onCancel}>
          {t('bulk.cancel')}
        </Button>
        <Button type="submit" disabled={busy || (mode === 'addToCollection' && target === null)}>
          {t('bulk.apply')}
        </Button>
      </div>
    </form>
  );
}
