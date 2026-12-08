import type { DashboardTab } from '@hort/shared';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useCockpitMoves } from '../../lib/use-cockpit-moves.js';
import { Button } from '../Button.js';
import { DIALOG_ACTIONS } from '../Dialog.js';
import { useToast } from '../Toast.js';

/** Moves one cockpit link to another group (from the link's "…" menu). */
export function MoveLinkForm({
  tabs,
  itemId,
  groupId,
  onDone,
  onCancel,
}: {
  tabs: DashboardTab[];
  itemId: string;
  groupId: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const moves = useCockpitMoves();
  const selectId = useId();
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (target === '') return;
    setBusy(true);
    void moves.moveItemTo(itemId, target, Number.MAX_SAFE_INTEGER).then((moved) => {
      setBusy(false);
      toast(moved ? t('cockpit.moved') : t('cockpit.alreadyInTarget'));
      onDone();
    });
  };

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={selectId} className="text-sm font-medium">
          {t('cockpit.moveTarget')}
        </label>
        <select
          id={selectId}
          // eslint-disable-next-line jsx-a11y/no-autofocus -- the only field of this small dialog
          autoFocus
          value={target}
          onChange={(event) => {
            setTarget(event.target.value);
          }}
          className="rounded-md border border-border bg-surface px-2 py-2 text-sm"
        >
          <option value="">{t('cockpit.chooseGroup')}</option>
          {tabs.map((tab) => (
            <optgroup key={tab.id} label={tab.name}>
              {tab.groups
                .filter((group) => group.id !== groupId)
                .map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </div>
      <div className={DIALOG_ACTIONS}>
        <Button variant="secondary" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" disabled={busy || target === ''}>
          {t('cockpit.move')}
        </Button>
      </div>
    </form>
  );
}
