import { useEffect, useId, useRef, type ReactNode } from 'react';

/**
 * Class for a form's button row inside a dialog: it sticks to the bottom of the dialog, so Save
 * is always reachable without scrolling – on phones (full screen) and in long dialogs on
 * computers.
 */
export const DIALOG_ACTIONS =
  // -bottom-4/-6 + extra bottom padding covers the scroll container's own padding (p-4, md:p-6),
  // so no content shows below the bar; the safe area keeps it above the iPhone home indicator.
  'sticky -bottom-4 -mb-4 flex justify-end gap-2 border-t border-border bg-surface pt-3 pb-[calc(1.75rem+env(safe-area-inset-bottom))] md:-bottom-6 md:-mb-6 md:pb-6';

/**
 * The page behind an open dialog does not scroll. The lock goes once no dialog is open any more –
 * also when one disappears while open (a link in it changed the page, issue #5).
 */
function releaseScrollLock(): void {
  if (!document.querySelector('dialog[open]')) {
    document.documentElement.classList.remove('overflow-hidden');
  }
}

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** A panel at the right edge from md up (help), instead of a centered card. */
  side?: boolean;
}

/**
 * Modal dialog on the native <dialog> element: the browser provides the focus trap,
 * Escape handling and an inert background. No inline <style> injection (strict CSP).
 * Content is only mounted while open, so forms start fresh each time.
 */
export function Dialog({ open, onClose, title, children, side = false }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      returnFocus.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
      document.documentElement.classList.add('overflow-hidden');
      // Browsers may focus the scroll container first; start at the marked field, else the
      // first one (a selector list would match in document order, not by preference).
      (
        dialog.querySelector<HTMLElement>('[data-autofocus]') ??
        dialog.querySelector<HTMLElement>('input, select, textarea, button')
      )?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Removed while open (the page changed under it): no close event will come, so close it and
  // release the lock here.
  useEffect(() => {
    const dialog = ref.current;
    return () => {
      if (dialog?.open) dialog.close();
      releaseScrollLock();
    };
  }, []);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleClose = () => {
      // The close event fires a task later; if the dialog was reopened meanwhile, it is stale.
      if (dialog.open) return;
      releaseScrollLock();
      // The close event fires a task later; never steal focus the user has moved meanwhile.
      const active = document.activeElement;
      if (!active || active === document.body || dialog.contains(active)) {
        returnFocus.current?.focus();
      }
      onClose();
    };
    // Escape: report the close right away (the close event comes a task later), so state that
    // depends on it — e.g. a toggle shortcut — is never out of date.
    const handleCancel = () => {
      onClose();
    };
    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);
    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
    };
  }, [onClose]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // Full screen on phones; from md up a centered card, or a panel at the right edge.
      className={`m-0 h-dvh max-h-none w-screen max-w-none border-border bg-surface p-0 text-fg shadow-lg backdrop:bg-overlay ${
        side
          ? 'md:mr-0 md:ml-auto md:w-[min(34rem,calc(100vw-2rem))] md:border-l'
          : 'md:m-auto md:h-fit md:max-h-[85vh] md:w-[min(36rem,calc(100vw-2rem))] md:rounded-2xl md:border'
      }`}
    >
      {open ? (
        <div
          className={`flex h-full flex-col gap-4 overflow-y-auto p-4 pt-[max(1rem,env(safe-area-inset-top))] md:p-6 ${side ? '' : 'md:max-h-[85vh]'}`}
        >
          <h2 id={titleId} className="font-display text-xl font-bold tracking-[-0.01em]">
            {title}
          </h2>
          {children}
        </div>
      ) : null}
    </dialog>
  );
}
