import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './Button.js';

interface TrashActionsProps {
  title: string;
  onRestore: () => void;
  onDeleteForever: () => void;
}

/** Actions for a bookmark in the trash: restore, or delete for good after a confirmation. */
export function TrashActions({ title, onRestore, onDeleteForever }: TrashActionsProps) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  if (asking) {
    return (
      <div
        role="alert"
        className="mt-2 flex flex-col gap-2 rounded-md border border-danger bg-danger-bg p-3 text-sm"
      >
        <p>{t('trash.deleteForeverQuestion', { title })}</p>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            className="px-2 py-1 text-xs"
            onClick={() => {
              setAsking(false);
            }}
          >
            {t('trash.cancel')}
          </Button>
          <Button className="bg-danger px-2 py-1 text-xs text-bg" onClick={onDeleteForever}>
            {t('trash.confirm')}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="mt-2 flex flex-wrap gap-x-2 gap-y-1 [&>button]:whitespace-nowrap">
      <Button
        variant="ghost"
        className="px-2 py-1 text-xs"
        aria-label={t('trash.restoreLabel', { title })}
        onClick={onRestore}
      >
        {t('trash.restore')}
      </Button>
      <Button
        variant="ghost"
        className="px-2 py-1 text-xs text-danger"
        aria-label={t('trash.deleteForeverLabel', { title })}
        onClick={() => {
          setAsking(true);
        }}
      >
        {t('trash.deleteForever')}
      </Button>
    </div>
  );
}
