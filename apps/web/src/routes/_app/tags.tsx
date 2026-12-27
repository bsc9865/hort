import {
  TAG_NAME_MAX,
  tagKey,
  type Tag,
  type TagColor,
  type TagOperationResponse,
} from '@hort/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useCallback, useId, useMemo, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys } from '../../api/bookmarks.js';
import { ApiRequestError } from '../../api/client.js';
import {
  allTagsQuery,
  createTag,
  deleteTag,
  mergeTags,
  tagKeys,
  undoTagOperation,
  updateTag,
} from '../../api/tags.js';
import { tagQuery } from '../../components/BookmarkList.js';
import { Button } from '../../components/Button.js';
import { ColorPicker } from '../../components/cockpit/ColorPicker.js';
import { Dialog, DIALOG_ACTIONS } from '../../components/Dialog.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { TextField } from '../../components/TextField.js';
import { useToast } from '../../components/Toast.js';
import { PALETTE_BG } from '../../lib/palette.js';
import { filterTree, flatten, subtreeIds, tagTree, type TagNode } from '../../lib/tag-tree.js';
import { validateRequired } from '../../lib/validation.js';
import { HelpButton } from '../../help/HelpButton.js';

/** Tag manager: hierarchy, rename, color, merge and delete with undo (ADR 0036). */
export const Route = createFileRoute('/_app/tags')({ component: TagsPage });

type Editing = { mode: 'create' } | { mode: 'edit'; tag: Tag } | null;

function TagsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const query = useQuery(allTagsQuery);
  const tags = useMemo(() => query.data ?? [], [query.data]);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Editing>(null);
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const filterId = useId();

  const tree = useMemo(() => tagTree(tags), [tags]);
  const visible = useMemo(() => filterTree(tree, filter), [tree, filter]);
  const paths = useMemo(
    () => new Map(flatten(tree).map((node) => [node.tag.id, node.path])),
    [tree],
  );
  // Selections of tags that no longer exist (merged, deleted) are ignored.
  const chosen = tags.filter((tag) => selected.has(tag.id));

  const refresh = () =>
    Promise.all(
      [tagKeys.all, bookmarkKeys.all].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );

  /** Toast with an undo button for a merge or delete. */
  const done = (message: string, result: TagOperationResponse) => {
    toast(message, {
      action: {
        label: t('bookmarks.undo'),
        onClick: () => {
          undoTagOperation(result.operationId).then(
            async (restored) => {
              await refresh();
              toast(t('tags.undone', { count: restored }));
            },
            (caught: unknown) => {
              setError(caught);
            },
          );
        },
      },
    });
  };

  const remove = (tag: Tag) => {
    setError(null);
    deleteTag(tag.id).then(
      async (result) => {
        setSelected((current) => {
          const next = new Set(current);
          next.delete(tag.id);
          return next;
        });
        await refresh();
        done(t('tags.deleted', { name: tag.name, count: result.bookmarks }), result);
        requestAnimationFrame(() => {
          document.querySelector<HTMLElement>('#main h1')?.focus();
        });
      },
      (caught: unknown) => {
        setError(caught);
      },
    );
  };

  const toggle = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const closeEditor = useCallback(() => {
    setEditing(null);
  }, []);
  const closeMerge = useCallback(() => {
    setMerging(false);
  }, []);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 tabIndex={-1} className="text-2xl font-semibold outline-none">
            {t('tags.title')}
          </h1>
          <HelpButton topic="tags" label={t('tags.title')} />
        </div>
        <Button
          onClick={() => {
            setEditing({ mode: 'create' });
          }}
        >
          {t('tags.new')}
        </Button>
      </div>
      <p className="text-sm text-muted">{t('tags.intro')}</p>
      <ErrorAlert error={error ?? query.error} />

      <div className="flex flex-col gap-1">
        <label htmlFor={filterId} className="text-sm font-medium">
          {t('tags.filter')}
        </label>
        <input
          id={filterId}
          type="search"
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value);
          }}
          className="rounded-md border border-border bg-surface px-3 py-2 text-base"
        />
      </div>

      {chosen.length > 0 ? (
        <div
          role="region"
          aria-label={t('tags.selectionLabel')}
          className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface p-2 text-sm shadow"
        >
          <span aria-live="polite">{t('tags.selectedCount', { count: chosen.length })}</span>
          <Button
            onClick={() => {
              setMerging(true);
            }}
          >
            {t('tags.merge')}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setSelected(new Set());
            }}
          >
            {t('tags.clearSelection')}
          </Button>
        </div>
      ) : null}

      {query.isPending ? <p className="text-muted">{t('tags.loading')}</p> : null}
      {query.isSuccess && tags.length === 0 ? <p>{t('tags.empty')}</p> : null}
      {query.isSuccess && tags.length > 0 && visible.length === 0 ? (
        <p>{t('tags.noMatch')}</p>
      ) : null}
      {visible.length > 0 ? (
        <TagList
          nodes={visible}
          label={t('tags.listLabel', { count: tags.length })}
          selected={selected}
          onToggle={toggle}
          onEdit={(tag) => {
            setEditing({ mode: 'edit', tag });
          }}
          onDelete={remove}
        />
      ) : null}

      <Dialog
        open={editing !== null}
        onClose={closeEditor}
        title={editing?.mode === 'edit' ? t('tags.editTitle') : t('tags.createTitle')}
      >
        {editing ? (
          <TagForm
            tag={editing.mode === 'edit' ? editing.tag : undefined}
            tags={tags}
            paths={paths}
            onDone={async (message) => {
              await refresh();
              toast(message);
              setEditing(null);
            }}
            onMerge={(tag, target) => {
              setSelected(new Set([tag.id, target.id]));
              setEditing(null);
              setMerging(true);
            }}
            onCancel={closeEditor}
          />
        ) : null}
      </Dialog>

      <Dialog open={merging} onClose={closeMerge} title={t('tags.mergeTitle')}>
        {merging ? (
          <MergeForm
            chosen={chosen}
            tags={tags}
            paths={paths}
            onDone={async (result, target) => {
              setSelected(new Set());
              setMerging(false);
              await refresh();
              done(
                t('tags.merged', {
                  count: result.tags,
                  name: target.name,
                  bookmarks: result.bookmarks,
                }),
                result,
              );
            }}
            onCancel={closeMerge}
          />
        ) : null}
      </Dialog>
    </div>
  );
}

function TagList({
  nodes,
  label,
  selected,
  onToggle,
  onEdit,
  onDelete,
}: {
  nodes: TagNode[];
  label?: string;
  selected: Set<string>;
  onToggle: (id: string) => void;
  onEdit: (tag: Tag) => void;
  onDelete: (tag: Tag) => void;
}) {
  const { t } = useTranslation();
  return (
    <ul
      aria-label={label}
      className={
        label ? 'flex flex-col gap-1' : 'mt-1 flex flex-col gap-1 border-l border-border pl-4'
      }
    >
      {nodes.map(({ tag, children }) => (
        <li key={tag.id} data-tag={tag.name}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-surface px-3 py-2">
            <input
              type="checkbox"
              checked={selected.has(tag.id)}
              onChange={() => {
                onToggle(tag.id);
              }}
              aria-label={t('tags.select', { name: tag.name })}
            />
            <span
              aria-hidden="true"
              className={`h-3 w-3 shrink-0 rounded-full border border-border ${tag.color ? PALETTE_BG[tag.color] : ''}`}
            />
            <Link
              to="/library"
              search={{ q: tagQuery(tag.name) }}
              className="min-w-0 font-medium wrap-anywhere hover:underline"
            >
              {tag.name}
            </Link>
            <span className="text-sm text-muted">{t('tags.count', { count: tag.count })}</span>
            <span className="ml-auto flex gap-1">
              <Button
                variant="ghost"
                aria-label={t('tags.editLabel', { name: tag.name })}
                onClick={() => {
                  onEdit(tag);
                }}
              >
                {t('tags.edit')}
              </Button>
              <Button
                variant="ghost"
                className="text-danger"
                aria-label={t('tags.deleteLabel', { name: tag.name })}
                onClick={() => {
                  onDelete(tag);
                }}
              >
                {t('tags.delete')}
              </Button>
            </span>
          </div>
          {children.length > 0 ? (
            <TagList
              nodes={children}
              selected={selected}
              onToggle={onToggle}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** Parent choices: every tag except the tag itself and its subtree, by path. */
function ParentSelect({
  value,
  onChange,
  tags,
  paths,
  exclude,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
  tags: Tag[];
  paths: Map<string, string>;
  exclude: Set<string>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const options = tags
    .filter((tag) => !exclude.has(tag.id))
    .map((tag) => ({ id: tag.id, path: paths.get(tag.id) ?? tag.name }))
    .sort((a, b) => a.path.localeCompare(b.path, undefined, { sensitivity: 'base' }));
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {t('tags.parent')}
      </label>
      <select
        id={id}
        value={value ?? ''}
        onChange={(event) => {
          onChange(event.target.value === '' ? null : event.target.value);
        }}
        className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
      >
        <option value="">{t('tags.topLevel')}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.path}
          </option>
        ))}
      </select>
    </div>
  );
}

function TagForm({
  tag,
  tags,
  paths,
  onDone,
  onMerge,
  onCancel,
}: {
  tag: Tag | undefined;
  tags: Tag[];
  paths: Map<string, string>;
  onDone: (message: string) => Promise<void>;
  onMerge: (tag: Tag, target: Tag) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(tag?.name ?? '');
  const [parentId, setParentId] = useState<string | null>(tag?.parentId ?? null);
  const [color, setColor] = useState<TagColor | null>(tag?.color ?? null);
  const [nameError, setNameError] = useState<string>();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const exclude = useMemo(() => (tag ? subtreeIds(tags, tag.id) : new Set<string>()), [tag, tags]);
  // Renaming to an existing name means: merge into that tag (offered instead of failing).
  const clash = tags.find((other) => other.id !== tag?.id && tagKey(other.name) === tagKey(name));

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const required = validateRequired(name.trim(), t);
    setNameError(required ?? (clash ? t('tags.nameTaken', { name: clash.name }) : undefined));
    if (required || clash) return;
    setBusy(true);
    setError(null);
    const request = tag
      ? updateTag(tag.id, { name, parentId, color })
      : createTag({ name, parentId, color });
    request.then(
      async (saved) => {
        await onDone(
          tag ? t('tags.saved', { name: saved.name }) : t('tags.created', { name: saved.name }),
        );
      },
      (caught: unknown) => {
        setBusy(false);
        if (caught instanceof ApiRequestError && caught.code === 'CONFLICT') {
          setNameError(t('tags.nameTaken', { name: name.trim() }));
        } else {
          setError(caught);
        }
      },
    );
  };

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <ErrorAlert error={error} />
      <TextField
        label={t('tags.name')}
        name="name"
        required
        maxLength={TAG_NAME_MAX}
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          setNameError(undefined);
        }}
        hint={tag ? t('tags.renameHint', { count: tag.count }) : undefined}
        error={nameError}
      />
      {tag && clash && nameError ? (
        <Button
          variant="secondary"
          className="self-start"
          onClick={() => {
            onMerge(tag, clash);
          }}
        >
          {t('tags.mergeInto', { name: clash.name })}
        </Button>
      ) : null}
      <ParentSelect
        value={parentId}
        onChange={setParentId}
        tags={tags}
        paths={paths}
        exclude={exclude}
      />
      <ColorPicker value={color} onChange={setColor} />
      <div className={DIALOG_ACTIONS}>
        <Button variant="secondary" onClick={onCancel}>
          {t('tags.cancel')}
        </Button>
        <Button type="submit" disabled={busy}>
          {tag ? t('tags.save') : t('tags.create')}
        </Button>
      </div>
    </form>
  );
}

function MergeForm({
  chosen,
  tags,
  paths,
  onDone,
  onCancel,
}: {
  chosen: Tag[];
  tags: Tag[];
  paths: Map<string, string>;
  onDone: (result: TagOperationResponse, target: Tag) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  // Default target: the most used of the selected tags.
  const [targetId, setTargetId] = useState(
    () => [...chosen].sort((a, b) => b.count - a.count)[0]?.id ?? '',
  );
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const target = tags.find((tag) => tag.id === targetId);
  const sources = chosen.filter((tag) => tag.id !== targetId);
  const pathOf = (tag: Tag) => paths.get(tag.id) ?? tag.name;
  const others = tags
    .filter((tag) => !chosen.includes(tag))
    .sort((a, b) => pathOf(a).localeCompare(pathOf(b), undefined, { sensitivity: 'base' }));

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!target || sources.length === 0) return;
    setBusy(true);
    setError(null);
    mergeTags({ sourceIds: sources.map((tag) => tag.id), targetId }).then(
      async (result) => {
        await onDone(result, target);
      },
      (caught: unknown) => {
        setBusy(false);
        setError(caught);
      },
    );
  };

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <ErrorAlert error={error} />
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="text-sm font-medium">
          {t('tags.mergeTarget')}
        </label>
        <select
          id={id}
          value={targetId}
          onChange={(event) => {
            setTargetId(event.target.value);
          }}
          className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
        >
          <optgroup label={t('tags.mergeSelected')}>
            {chosen.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {pathOf(tag)} ({t('tags.count', { count: tag.count })})
              </option>
            ))}
          </optgroup>
          {others.length > 0 ? (
            <optgroup label={t('tags.mergeOther')}>
              {others.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {pathOf(tag)} ({t('tags.count', { count: tag.count })})
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
      </div>
      {sources.length > 0 && target ? (
        <div className="flex flex-col gap-1 text-sm">
          <p>{t('tags.mergeExplain', { count: sources.length, name: target.name })}</p>
          <ul className="list-disc pl-5">
            {sources.map((tag) => (
              <li key={tag.id}>{pathOf(tag)}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm">{t('tags.mergeNeedsTwo')}</p>
      )}
      <div className={DIALOG_ACTIONS}>
        <Button variant="secondary" onClick={onCancel}>
          {t('tags.cancel')}
        </Button>
        <Button type="submit" disabled={busy || sources.length === 0}>
          {t('tags.mergeConfirm')}
        </Button>
      </div>
    </form>
  );
}
