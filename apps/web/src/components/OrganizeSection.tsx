import type { OrganizeResponse } from '@hort/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { aiStatusQuery } from '../api/ai.js';
import { bookmarkKeys, bulkAction, undoBulk } from '../api/bookmarks.js';
import { api, unwrap } from '../api/client.js';
import { collectionApi, collectionKeys } from '../api/collections.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { useToast } from './Toast.js';

const box = 'flex flex-col gap-3 rounded-xl border border-border bg-surface p-6';
type Proposal = OrganizeResponse['proposals'][number];

const targetName = (proposal: Proposal) =>
  proposal.target.kind === 'existing' ? proposal.target.path : proposal.target.name;

/**
 * AI proposals to sort bookmarks without a collection (ADR 0064): reviewed one by one,
 * applied with the bulk endpoint, undoable.
 */
export function OrganizeSection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const enabled = useQuery(aiStatusQuery).data?.features.organize ?? false;
  const [result, setResult] = useState<OrganizeResponse | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (!enabled) return null;

  const fetchProposals = () => {
    setBusy(true);
    setError(null);
    unwrap(api.POST('/ai/organize'))
      .then((next) => {
        setResult(next);
        setChosen(new Set(next.proposals.map((p) => p.bookmark.id)));
      })
      .catch((caught: unknown) => {
        setError(caught);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const apply = async () => {
    if (!result) return;
    const selected = result.proposals.filter((p) => chosen.has(p.bookmark.id));
    // One target collection → its bookmarks; new collections are created first.
    const groups = new Map<string, { collectionId?: string; name?: string; ids: string[] }>();
    for (const proposal of selected) {
      const key =
        proposal.target.kind === 'existing'
          ? `id:${proposal.target.collectionId}`
          : `new:${proposal.target.name.toLowerCase()}`;
      const group =
        groups.get(key) ??
        (proposal.target.kind === 'existing'
          ? { collectionId: proposal.target.collectionId, ids: [] }
          : { name: proposal.target.name, ids: [] });
      group.ids.push(proposal.bookmark.id);
      groups.set(key, group);
    }
    const operations: string[] = [];
    let moved = 0;
    for (const group of groups.values()) {
      const collectionId =
        group.collectionId ?? (await collectionApi.create({ name: group.name ?? '' })).id;
      const done = await bulkAction(group.ids, { type: 'addToCollection', collectionId });
      moved += done.affected;
      if (done.operationId) operations.push(done.operationId);
    }
    return { moved, operations };
  };

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
      queryClient.invalidateQueries({ queryKey: collectionKeys.all }),
    ]);

  const onApply = () => {
    setBusy(true);
    setError(null);
    apply()
      .then(async (outcome) => {
        await refresh();
        setResult(null);
        if (!outcome) return;
        toast(t('organize.applied', { count: outcome.moved }), {
          action: {
            label: t('bookmarks.undo'),
            onClick: () => {
              Promise.all(outcome.operations.map((id) => undoBulk(id))).then(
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

  return (
    <section aria-labelledby="organize-title" className={box}>
      <h2 id="organize-title" className="text-lg font-semibold">
        {t('organize.title')}
      </h2>
      <p className="text-sm text-muted">{t('organize.intro')}</p>
      <ErrorAlert error={error} />
      {result === null ? (
        <Button className="self-start px-3 py-1.5" disabled={busy} onClick={fetchProposals}>
          {busy ? t('organize.thinking') : t('organize.fetch')}
        </Button>
      ) : result.proposals.length === 0 ? (
        <p className="text-sm text-muted" role="status">
          {result.unsorted === 0 ? t('organize.allSorted') : t('organize.none')}
        </p>
      ) : (
        <>
          <p className="text-sm" role="status">
            {t('organize.found', { count: result.proposals.length, unsorted: result.unsorted })}
          </p>
          <ul aria-labelledby="organize-title" className="flex flex-col divide-y divide-border">
            {result.proposals.map((proposal) => (
              <li key={proposal.bookmark.id} className="py-1.5 text-sm">
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={chosen.has(proposal.bookmark.id)}
                    onChange={(event) => {
                      const next = new Set(chosen);
                      if (event.target.checked) next.add(proposal.bookmark.id);
                      else next.delete(proposal.bookmark.id);
                      setChosen(next);
                    }}
                  />
                  <span>
                    {proposal.bookmark.title} → <strong>{targetName(proposal)}</strong>
                    {proposal.target.kind === 'new' ? (
                      <span className="ml-1 text-xs text-muted">
                        ({t('organize.newCollection')})
                      </span>
                    ) : null}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || chosen.size === 0} onClick={onApply}>
              {t('organize.apply', { count: chosen.size })}
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setResult(null);
              }}
            >
              {t('organize.discard')}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
