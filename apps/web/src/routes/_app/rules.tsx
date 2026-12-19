import { RULE_NAME_MAX, SMART_QUERY_MAX, type Rule, type RuleAction } from '@hort/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useCallback, useEffect, useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys, undoBulk } from '../../api/bookmarks.js';
import { api, unwrap } from '../../api/client.js';
import { collectionsQuery, isSmartList } from '../../api/collections.js';
import { dashboardQuery } from '../../api/dashboard.js';
import {
  createRule,
  deleteRule,
  ruleKeys,
  rulesQuery,
  runRuleNow,
  updateRule,
} from '../../api/rules.js';
import { Button } from '../../components/Button.js';
import { ConfirmDelete } from '../../components/cockpit/ConfirmDelete.js';
import { Dialog, DIALOG_ACTIONS } from '../../components/Dialog.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { TextField } from '../../components/TextField.js';
import { useToast } from '../../components/Toast.js';
import {
  ACTION_TYPES,
  emptyDraft,
  fromDraft,
  toDraft,
  type ActionDraft,
} from '../../lib/rule-actions.js';
import { validateRequired } from '../../lib/validation.js';
import { HelpButton } from '../../help/HelpButton.js';

/** Automation rules: a search as condition, actions on save or once a day (ADR 0045). */
export const Route = createFileRoute('/_app/rules')({ component: RulesPage });

type Editing = { mode: 'create' } | { mode: 'edit'; rule: Rule } | null;

function RulesPage() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const rules = useQuery(rulesQuery);
  const [editing, setEditing] = useState<Editing>(null);
  const [error, setError] = useState<unknown>(null);
  const close = useCallback(() => {
    setEditing(null);
  }, []);
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ruleKeys.all }),
      queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
    ]);
  const dateFormat = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'short',
    timeStyle: 'short',
  });

  const run = (rule: Rule) => {
    setError(null);
    runRuleNow(rule.id).then(
      async ({ affected, operationId }) => {
        await refresh();
        if (affected === 0 || !operationId) {
          toast(t('rules.ranNothing', { name: rule.name, count: affected }));
          return;
        }
        toast(t('rules.ran', { name: rule.name, count: affected }), {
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
      },
      (caught: unknown) => {
        setError(caught);
      },
    );
  };

  const toggle = (rule: Rule, enabled: boolean) => {
    setError(null);
    updateRule(rule.id, { enabled }).then(
      async () => {
        await refresh();
        toast(
          enabled
            ? t('rules.enabledToast', { name: rule.name })
            : t('rules.disabledToast', { name: rule.name }),
        );
      },
      (caught: unknown) => {
        setError(caught);
      },
    );
  };

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold">{t('rules.title')}</h1>
          <HelpButton topic="rules" label={t('rules.title')} />
        </div>
        <Button
          onClick={() => {
            setEditing({ mode: 'create' });
          }}
        >
          {t('rules.new')}
        </Button>
      </div>
      <p className="text-sm text-muted">{t('rules.intro')}</p>
      <ErrorAlert error={error ?? rules.error} />
      {rules.data?.length === 0 ? <p>{t('rules.empty')}</p> : null}
      <ul aria-label={t('rules.listLabel')} className="flex flex-col gap-3">
        {rules.data?.map((rule) => (
          <li
            key={rule.id}
            className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h2 className="font-semibold">{rule.name}</h2>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={(event) => {
                    toggle(rule, event.target.checked);
                  }}
                />
                {t('rules.enabledLabel', { name: rule.name })}
              </label>
            </div>
            <p className="text-sm">
              {t('rules.when')} <code className="rounded bg-bg px-1">{rule.query}</code>
              {' · '}
              {[
                rule.onSave ? t('rules.onSave') : null,
                rule.onSchedule ? t('rules.onSchedule') : null,
              ]
                .filter(Boolean)
                .join(', ') || t('rules.manualOnly')}
            </p>
            <ul aria-label={t('rules.actionsLabel', { name: rule.name })} className="text-sm">
              {rule.actions.map((action, index) => (
                <li key={index}>
                  → <ActionLabel action={action} />
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted">
              {rule.lastRunAt
                ? t('rules.lastRun', {
                    date: dateFormat.format(new Date(rule.lastRunAt)),
                    count: rule.lastAffected,
                  })
                : t('rules.neverRun')}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                aria-label={t('rules.editLabel', { name: rule.name })}
                onClick={() => {
                  setEditing({ mode: 'edit', rule });
                }}
              >
                {t('rules.edit')}
              </Button>
              <Button
                variant="secondary"
                aria-label={t('rules.runLabel', { name: rule.name })}
                onClick={() => {
                  run(rule);
                }}
              >
                {t('rules.run')}
              </Button>
            </div>
          </li>
        ))}
      </ul>

      <Dialog
        open={editing !== null}
        onClose={close}
        title={editing?.mode === 'edit' ? t('rules.editTitle') : t('rules.createTitle')}
      >
        {editing ? (
          <RuleForm
            rule={editing.mode === 'edit' ? editing.rule : undefined}
            onCancel={close}
            onDone={async (message) => {
              close();
              await refresh();
              toast(message);
            }}
          />
        ) : null}
      </Dialog>
    </div>
  );
}

/** Human-readable action with collection and group names. */
function ActionLabel({ action }: { action: RuleAction }) {
  return <>{useActionText(action)}</>;
}

function useActionText(action: RuleAction): string {
  const { t } = useTranslation();
  const collections = useQuery(collectionsQuery).data ?? [];
  const tabs = useQuery(dashboardQuery).data?.tabs ?? [];
  switch (action.type) {
    case 'addTags':
    case 'removeTags':
      return t(`rules.actions.${action.type}Summary`, {
        tags: action.tags.map((tag) => `#${tag}`).join(', '),
      });
    case 'addToCollection':
    case 'moveToCollection':
      return t(`rules.actions.${action.type}Summary`, {
        name: collections.find((c) => c.id === action.collectionId)?.path ?? t('rules.missing'),
      });
    case 'addToGroup': {
      const tab = tabs.find((x) => x.groups.some((g) => g.id === action.groupId));
      const group = tab?.groups.find((g) => g.id === action.groupId);
      return t('rules.actions.addToGroupSummary', {
        name: tab && group ? `${tab.name} / ${group.name}` : t('rules.missing'),
      });
    }
    default:
      return t(`rules.actions.${action.type}`);
  }
}

/** How many bookmarks the condition matches right now, with a few titles. */
function usePreview(query: string) {
  const [debounced, setDebounced] = useState(query.trim());
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(query.trim());
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [query]);
  return useQuery({
    queryKey: [...ruleKeys.all, 'preview', debounced],
    enabled: debounced !== '',
    queryFn: ({ signal }) =>
      unwrap(api.GET('/bookmarks', { params: { query: { q: debounced, limit: 5 } }, signal })),
    placeholderData: (previous) => previous,
  });
}

function RuleForm({
  rule,
  onCancel,
  onDone,
}: {
  rule: Rule | undefined;
  onCancel: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(rule?.name ?? '');
  const [query, setQuery] = useState(rule?.query ?? '');
  const [onSave, setOnSave] = useState(rule?.onSave ?? true);
  const [onSchedule, setOnSchedule] = useState(rule?.onSchedule ?? false);
  const [drafts, setDrafts] = useState<ActionDraft[]>(
    rule ? rule.actions.map(toDraft) : [emptyDraft()],
  );
  const [errors, setErrors] = useState<{
    name?: string | undefined;
    query?: string | undefined;
    actions?: string[];
  }>({});
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const preview = usePreview(query);
  const previewId = useId();

  const change = (index: number, patch: Partial<ActionDraft>) => {
    setDrafts((current) => current.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  };

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const results = drafts.map(fromDraft);
    const actionErrors = results.map((result) =>
      'missing' in result ? t(`rules.missingField.${result.missing}`) : '',
    );
    const next = {
      name: validateRequired(name.trim(), t),
      query: validateRequired(query.trim(), t),
      ...(actionErrors.some(Boolean) ? { actions: actionErrors } : {}),
    };
    setErrors(next);
    if (next.name || next.query || next.actions) return;
    const actions = results.flatMap((result) => ('action' in result ? [result.action] : []));
    const body = { name: name.trim(), query: query.trim(), onSave, onSchedule, actions };
    setBusy(true);
    setError(null);
    (rule ? updateRule(rule.id, body) : createRule({ ...body, enabled: true })).then(
      async () => {
        await onDone(rule ? t('rules.saved') : t('rules.created'));
      },
      (caught: unknown) => {
        setBusy(false);
        setError(caught);
      },
    );
  };

  const remove = () => {
    if (!rule) return;
    setDeleting(true);
    deleteRule(rule.id).then(
      async () => {
        await onDone(t('rules.deleted', { name: rule.name }));
      },
      (caught: unknown) => {
        setDeleting(false);
        setError(caught);
      },
    );
  };

  const total = preview.data?.total ?? 0;
  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <ErrorAlert error={error} />
      <TextField
        label={t('rules.name')}
        name="name"
        required
        maxLength={RULE_NAME_MAX}
        value={name}
        onChange={(event) => {
          setName(event.target.value);
        }}
        error={errors.name}
      />
      <TextField
        label={t('rules.query')}
        hint={t('rules.queryHint')}
        name="query"
        required
        maxLength={SMART_QUERY_MAX}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
        }}
        error={errors.query}
      />
      <div id={previewId} aria-live="polite" className="text-sm text-muted">
        {query.trim() && preview.data ? (
          <>
            <p>{t('rules.preview', { count: total })}</p>
            {preview.data.items.length > 0 ? (
              <ul className="ml-4 list-disc">
                {preview.data.items.map((bookmark) => (
                  <li key={bookmark.id} className="truncate">
                    {bookmark.title || bookmark.url}
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">{t('rules.trigger')}</legend>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={onSave}
            onChange={(event) => {
              setOnSave(event.target.checked);
            }}
            className="mt-1"
          />
          <span>
            {t('rules.onSave')}
            <span className="block text-xs text-muted">{t('rules.onSaveHint')}</span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={onSchedule}
            onChange={(event) => {
              setOnSchedule(event.target.checked);
            }}
            className="mt-1"
          />
          <span>
            {t('rules.onSchedule')}
            <span className="block text-xs text-muted">{t('rules.onScheduleHint')}</span>
          </span>
        </label>
      </fieldset>
      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium">{t('rules.then')}</legend>
        {drafts.map((draft, index) => (
          <ActionRow
            key={index}
            index={index}
            draft={draft}
            error={errors.actions?.[index]}
            onChange={(patch) => {
              change(index, patch);
            }}
            {...(drafts.length > 1
              ? {
                  onRemove: () => {
                    setDrafts((current) => current.filter((_, i) => i !== index));
                  },
                }
              : {})}
          />
        ))}
        {drafts.length < 10 ? (
          <Button
            variant="ghost"
            className="self-start"
            onClick={() => {
              setDrafts((current) => [...current, emptyDraft()]);
            }}
          >
            {t('rules.addAction')}
          </Button>
        ) : null}
      </fieldset>
      {rule ? (
        <ConfirmDelete
          question={t('rules.deleteQuestion', { name: rule.name })}
          pending={deleting}
          onConfirm={remove}
        />
      ) : null}
      <div className={DIALOG_ACTIONS}>
        <Button variant="secondary" onClick={onCancel}>
          {t('rules.cancel')}
        </Button>
        <Button type="submit" disabled={busy}>
          {rule ? t('rules.save') : t('rules.create')}
        </Button>
      </div>
    </form>
  );
}

function ActionRow({
  index,
  draft,
  error,
  onChange,
  onRemove,
}: {
  index: number;
  draft: ActionDraft;
  error: string | undefined;
  onChange: (patch: Partial<ActionDraft>) => void;
  onRemove?: () => void;
}) {
  const { t } = useTranslation();
  const typeId = useId();
  const valueId = useId();
  const errorId = useId();
  const collections = (useQuery(collectionsQuery).data ?? []).filter((c) => !isSmartList(c));
  const tabs = useQuery(dashboardQuery).data?.tabs ?? [];
  const number = index + 1;
  const invalid = error ? { 'aria-invalid': true, 'aria-describedby': errorId } : {};
  const select = 'rounded-md border border-border bg-surface px-2 py-1.5 text-sm';

  return (
    <div className="flex flex-col gap-2 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={typeId} className="text-xs font-medium">
            {t('rules.actionType', { number })}
          </label>
          <select
            id={typeId}
            value={draft.type}
            onChange={(event) => {
              const type = ACTION_TYPES.find((value) => value === event.target.value);
              if (type) onChange({ type });
            }}
            className={select}
          >
            {ACTION_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`rules.actions.${type}`)}
              </option>
            ))}
          </select>
        </div>
        {draft.type === 'addTags' || draft.type === 'removeTags' ? (
          <div className="flex min-w-48 flex-1 flex-col gap-1">
            <label htmlFor={valueId} className="text-xs font-medium">
              {t('rules.tags', { number })}
            </label>
            <input
              id={valueId}
              value={draft.tags}
              placeholder={t('rules.tagsPlaceholder')}
              onChange={(event) => {
                onChange({ tags: event.target.value });
              }}
              className={select}
              {...invalid}
            />
          </div>
        ) : null}
        {draft.type === 'addToCollection' || draft.type === 'moveToCollection' ? (
          <div className="flex flex-col gap-1">
            <label htmlFor={valueId} className="text-xs font-medium">
              {t('rules.collection', { number })}
            </label>
            <select
              id={valueId}
              value={draft.collectionId}
              onChange={(event) => {
                onChange({ collectionId: event.target.value });
              }}
              className={select}
              {...invalid}
            >
              <option value="">{t('rules.choose')}</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.path}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {draft.type === 'addToGroup' ? (
          <div className="flex flex-col gap-1">
            <label htmlFor={valueId} className="text-xs font-medium">
              {t('rules.group', { number })}
            </label>
            <select
              id={valueId}
              value={draft.groupId}
              onChange={(event) => {
                onChange({ groupId: event.target.value });
              }}
              className={select}
              {...invalid}
            >
              <option value="">{t('rules.choose')}</option>
              {tabs.flatMap((tab) =>
                tab.groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {tab.name} / {group.name}
                  </option>
                )),
              )}
            </select>
          </div>
        ) : null}
        {onRemove ? (
          <Button variant="ghost" onClick={onRemove}>
            {t('rules.removeAction', { number })}
          </Button>
        ) : null}
      </div>
      {error ? (
        <p id={errorId} className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
