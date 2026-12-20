import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

interface MenuProps {
  /** Accessible name of the button (and of the menu). */
  label: string;
  /** What the button shows; defaults to the label. */
  button?: ReactNode;
  buttonClassName?: string;
  /** Which edge of the button the menu lines up with. */
  align?: 'start' | 'end';
  /** Opens above the button (e.g. at the bottom of a dialog). */
  up?: boolean;
  /** The items: elements with role="menuitem"; `close` closes the menu (e.g. after a choice). */
  children: (close: () => void) => ReactNode;
}

const ITEM = '[role="menuitem"]:not([aria-disabled="true"])';
/** Distance the menu keeps from the window's edges, in px. */
const EDGE = 8;

/**
 * Class for menu items (buttons or links), so all menus look alike. No text colour of its own:
 * the menu sets it, so `text-danger` on a destructive item wins.
 */
export const MENU_ITEM =
  'flex min-h-10 w-full items-center rounded-lg px-3 text-left text-sm hover:bg-surface-muted focus-visible:bg-surface-muted focus-visible:outline-none';

/**
 * A menu button (WAI-ARIA menu pattern): the button toggles a list of actions; arrow keys move
 * between them, Escape closes and returns to the button, a click outside or Tab closes it.
 */
export function Menu({
  label,
  button,
  buttonClassName = '',
  align = 'end',
  up = false,
  children,
}: MenuProps) {
  // `refocus`: return focus to the button after closing (not after a click outside or Tab).
  const [{ open, refocus }, setState] = useState({ open: false, refocus: false });
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const close = useCallback((back = true) => {
    setState({ open: false, refocus: back });
  }, []);

  useEffect(() => {
    if (!open && refocus) trigger.current?.focus();
  }, [open, refocus]);

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>(ITEM)?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open, close]);

  // The menu floats above the page (fixed), so a card that clips its content (cards, moodboard)
  // does not cut it off, and it stays inside the window: it moves sideways or opens upwards when
  // there is no room.
  useLayoutEffect(() => {
    const menu = list.current;
    const button = trigger.current;
    if (!open || !menu || !button) return;
    const place = () => {
      const anchor = button.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = menu;
      const viewWidth = document.documentElement.clientWidth;
      const viewHeight = window.innerHeight;
      const preferred = align === 'end' ? anchor.right - width : anchor.left;
      const left = Math.max(EDGE, Math.min(preferred, viewWidth - width - EDGE));
      const below = anchor.bottom + 4;
      const above = anchor.top - 4 - height;
      const fitsBelow = below + height <= viewHeight - EDGE;
      const fitsAbove = above >= EDGE;
      const top = (up ? fitsAbove || !fitsBelow : !fitsBelow && fitsAbove) ? above : below;
      Object.assign(menu.style, {
        position: 'fixed',
        left: `${String(left)}px`,
        top: `${String(top)}px`,
        right: 'auto',
        bottom: 'auto',
        margin: '0',
      });
      // A transformed ancestor would make `fixed` relative to it: correct by the difference.
      const actual = menu.getBoundingClientRect();
      menu.style.left = `${String(2 * left - actual.left)}px`;
      menu.style.top = `${String(2 * top - actual.top)}px`;
    };
    place();
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', place, true);
    };
  }, [open, align, up]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(list.current?.querySelectorAll<HTMLElement>(ITEM) ?? [])];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const focus = (next: number) => {
      items[(next + items.length) % items.length]?.focus();
    };
    if (event.key === 'ArrowDown') focus(index + 1);
    else if (event.key === 'ArrowUp') focus(index - 1);
    else if (event.key === 'Home') focus(0);
    else if (event.key === 'End') focus(items.length - 1);
    else if (event.key === 'Escape') {
      event.stopPropagation();
      close();
    } else if (event.key === 'Tab') {
      close(false);
      return;
    } else return;
    event.preventDefault();
  };

  return (
    <div ref={root} className="relative inline-flex">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={button === undefined ? undefined : label}
        className={buttonClassName}
        onClick={() => {
          setState({ open: !open, refocus: false });
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            setState({ open: true, refocus: false });
          }
        }}
      >
        {button ?? label}
      </button>
      {open ? (
        <div
          ref={list}
          id={id}
          role="menu"
          aria-label={label}
          tabIndex={-1}
          onKeyDown={onKeyDown}
          className={`absolute ${up ? 'bottom-full mb-1' : 'top-full mt-1'} z-30 flex w-60 flex-col gap-0.5 rounded-xl border border-border bg-surface p-1.5 text-fg shadow-lg ${
            align === 'end' ? 'right-0' : 'left-0'
          }`}
        >
          {children(() => {
            close();
          })}
        </div>
      ) : null}
    </div>
  );
}
