import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../Button.js';

interface ConfirmDeleteProps {
  /** Explains what will be deleted, shown after the first click. */
  question: string;
  onConfirm: () => void;
  pending?: boolean;
  /** Text of the first button; "Delete…" by default. */
  label?: string;
}

/** Two-step delete for destructive actions without undo. */
export function ConfirmDelete({ question, onConfirm, pending = false, label }: ConfirmDeleteProps) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button
        variant="ghost"
        className="self-start text-danger"
        onClick={() => {
          setAsking(true);
        }}
      >
        {label ?? t('cockpit.delete')}
      </Button>
    );
  }
  return (
    <div
      role="alert"
      className="flex flex-col gap-2 rounded-md border border-danger bg-danger-bg p-3 text-sm"
    >
      <p>{question}</p>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          onClick={() => {
            setAsking(false);
          }}
        >
          {t('cockpit.cancel')}
        </Button>
        <Button className="bg-danger text-bg" disabled={pending} onClick={onConfirm}>
          {t('cockpit.confirmDelete')}
        </Button>
      </div>
    </div>
  );
}
