import { Link } from '@tanstack/react-router';
import { useEffect, useId, useRef, useState } from 'react';
import { useFloating } from '../lib/use-floating.js';
import { useTranslation } from 'react-i18next';

/**
 * The round account button of the header (docs/DESIGN.md) with who is signed in, the settings
 * and signing out. A disclosure: Escape or a click elsewhere closes it.
 */
export function AccountMenu({
  email,
  onSignOut,
  signingOut,
}: {
  email: string;
  onSignOut: () => void;
  signingOut: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useFloating(open, button, panel);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const initial = (email.trim()[0] ?? '?').toUpperCase();
  const item =
    'flex min-h-11 w-full items-center rounded-md px-3 text-left text-sm text-fg-secondary hover:bg-surface-muted';
  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-label={t('account.menu')}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setOpen((value) => !value);
        }}
        className="flex size-11 items-center justify-center rounded-full bg-amber-soft font-semibold text-amber-ink"
      >
        {initial}
      </button>
      {open ? (
        <div
          ref={panel}
          id={id}
          className="absolute right-0 z-30 mt-2 flex w-64 flex-col gap-1 rounded-xl border border-border bg-surface p-2 shadow-lg"
        >
          <p className="px-3 py-2 text-sm text-muted">{t('auth.signedInAs', { email })}</p>
          <Link
            to="/settings"
            className={item}
            onClick={() => {
              setOpen(false);
            }}
          >
            {t('nav.settings')}
          </Link>
          <Link
            to="/help"
            className={item}
            aria-keyshortcuts="Shift+?"
            onClick={() => {
              setOpen(false);
            }}
          >
            {t('nav.help')}
          </Link>
          <button type="button" className={item} disabled={signingOut} onClick={onSignOut}>
            {t('auth.logout')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
