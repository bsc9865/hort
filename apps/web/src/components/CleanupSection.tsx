import type { Tag } from '@hort/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys } from '../api/bookmarks.js';
import { collectionApi, collectionKeys } from '../api/collections.js';
import { deleteTag, mergeTags, tagKeys, undoTagOperation } from '../api/tags.js';
import { cleanupKeys, cleanupSuggestionsQuery } from '../api/usage.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { useToast } from './Toast.js';

const box = 'flex flex-col gap-3 rounded-xl border border-border bg-surface p-6';

/**
 * Cleanup assistant (ADR 0056): reviewable proposals for tags and collections. Merging and
 * deleting tags can be undone; empty collections hold nothing that could be lost.
 */
export function CleanupSection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const data = useQuery(cleanupSuggestionsQuery).data;
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () =>
    Promise.all(
      [cleanupKeys.all, tagKeys.all, bookmarkKeys.all, collectionKeys.all].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );

  /** Runs tag operations and offers one undo for all of them. */
  const tagOperation = (run: () => Promise<string[]>, message: string) => {
    setBusy(true);
    setError(null);
    run()
      .then(async (operationIds) => {
        await refresh();
        toast(message, {
          action: {
            label: t('bookmarks.undo'),
            onClick: () => {
              Promise.all([...operationIds].reverse().map((id) => undoTagOperation(id))).then(
                async () => {
                  await refresh();
                  toast(t('cleanup.undone'));
                },
                (caught: unknown) => {
                  setError(caught);
                },
              );
            },
          },
        });
      })
      .catch((caught: unknown) => {
        setError(caught);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const merge = (target: Tag, sources: Tag[]) => {
    tagOperation(
      async () => [
        (await mergeTags({ targetId: target.id, sourceIds: sources.map((s) => s.id) })).operationId,
      ],
      t('cleanup.merged', { target: target.name }),
    );
  };
  const removeTags = (list: Tag[]) => {
    tagOperation(
      async () => {
        const ids: string[] = [];
        for (const tag of list) ids.push((await deleteTag(tag.id)).operationId);
        return ids;
      },
      t('cleanup.tagsDeleted', { count: list.length }),
    );
  };
  const removeCollection = (id: string, name: string) => {
    setError(null);
    collectionApi.remove(id).then(
      async () => {
        await refresh();
        toast(t('cleanup.collectionDeleted', { name }));
      },
      (caught: unknown) => {
        setError(caught);
      },
    );
  };

  if (!data) return null;
  const nothing =
    data.tagGroups.length === 0 &&
    data.unusedTags.length === 0 &&
    data.emptyCollections.length === 0 &&
    data.duplicateGroups === 0;

  return (
    <section aria-labelledby="cleanup-title" className={box}>
      <h2 id="cleanup-title" className="text-lg font-semibold">
        {t('cleanup.title')}
      </h2>
      <p className="text-sm text-muted">{t('cleanup.intro')}</p>
      <ErrorAlert error={error} />
      {nothing ? <p className="text-sm text-muted">{t('cleanup.nothing')}</p> : null}

      {data.tagGroups.length > 0 ? (
        <>
          <h3 id="cleanup-tags" className="text-sm font-semibold">
            {t('cleanup.similarTags')}
          </h3>
          <ul aria-labelledby="cleanup-tags" className="flex flex-col divide-y divide-border">
            {data.tagGroups.map(({ target, sources }) => (
              <li key={target.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1 wrap-anywhere">
                  {t('cleanup.mergeInto', {
                    sources: sources.map((s) => `#${s.name} (${String(s.count)})`).join(', '),
                    target: `#${target.name} (${String(target.count)})`,
                  })}
                </span>
                <Button
                  variant="secondary"
                  className="px-3 py-1.5"
                  disabled={busy}
                  aria-label={t('cleanup.mergeLabel', { target: target.name })}
                  onClick={() => {
                    merge(target, sources);
                  }}
                >
                  {t('cleanup.merge')}
                </Button>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {data.unusedTags.length > 0 ? (
        <>
          <h3 id="cleanup-unused" className="text-sm font-semibold">
            {t('cleanup.unusedTags', { count: data.unusedTags.length })}
          </h3>
          <p className="text-sm wrap-anywhere text-muted">
            {data.unusedTags.map((tag) => `#${tag.name}`).join(', ')}
          </p>
          <Button
            variant="secondary"
            className="self-start px-3 py-1.5"
            disabled={busy}
            onClick={() => {
              removeTags(data.unusedTags);
            }}
          >
            {t('cleanup.deleteUnused', { count: data.unusedTags.length })}
          </Button>
        </>
      ) : null}

      {data.emptyCollections.length > 0 ? (
        <>
          <h3 id="cleanup-collections" className="text-sm font-semibold">
            {t('cleanup.emptyCollections')}
          </h3>
          <ul
            aria-labelledby="cleanup-collections"
            className="flex flex-col divide-y divide-border"
          >
            {data.emptyCollections.map((collection) => (
              <li key={collection.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1 wrap-anywhere">{collection.path}</span>
                <Button
                  variant="ghost"
                  className="px-3 py-1.5"
                  aria-label={t('cleanup.deleteCollectionLabel', { name: collection.path })}
                  onClick={() => {
                    removeCollection(collection.id, collection.path);
                  }}
                >
                  {t('cleanup.deleteCollection')}
                </Button>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {data.duplicateGroups > 0 ? (
        <p className="text-sm">
          {t('cleanup.duplicates', { count: data.duplicateGroups })}{' '}
          <Link to="/duplicates" className="underline">
            {t('cleanup.showDuplicates')}
          </Link>
        </p>
      ) : null}
    </section>
  );
}
