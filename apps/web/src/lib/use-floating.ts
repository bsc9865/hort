import { useLayoutEffect, type RefObject } from 'react';

/** Distance a floating panel keeps from the window's edges, in px. */
const EDGE = 8;
/** Gap between the anchor and the panel, in px. */
const GAP = 4;

interface FloatingOptions {
  /** Which edge of the anchor the panel lines up with. */
  align?: 'start' | 'end';
  /** Prefer opening above the anchor. */
  up?: boolean;
  /** As wide as the anchor (suggestion lists under a field). */
  matchWidth?: boolean;
  /** Changes when the content changes size (e.g. filtered suggestions), to place it again. */
  contentKey?: unknown;
}

/**
 * Places an open popup (menu, panel, suggestion list) next to its anchor with `position: fixed`,
 * so no card, list or dialog that clips its content cuts it off, and keeps it inside the window:
 * it moves sideways, opens on the side with more room, and scrolls when neither side has enough.
 * It follows the anchor on scroll and resize. Without the panel open it does nothing, so the
 * popup's own classes (absolute, below its anchor) stay the fallback.
 */
export function useFloating(
  open: boolean,
  anchor: RefObject<HTMLElement | null>,
  panel: RefObject<HTMLElement | null>,
  { align = 'end', up = false, matchWidth = false, contentKey }: FloatingOptions = {},
): void {
  useLayoutEffect(() => {
    const target = anchor.current;
    const element = panel.current;
    if (!open || !target || !element) return;
    const place = () => {
      placeFloating(target, element, { align, up, matchWidth });
    };
    place();
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', place, true);
    };
  }, [open, anchor, panel, align, up, matchWidth, contentKey]);
}

/** Places `element` next to `target` (see useFloating); exported for tests. */
export function placeFloating(
  target: HTMLElement,
  element: HTMLElement,
  { align, up, matchWidth }: Required<Omit<FloatingOptions, 'contentKey'>>,
): void {
  const style = element.style;
  // Measure at its natural size first.
  Object.assign(style, {
    position: 'fixed',
    left: '0px',
    top: '0px',
    right: 'auto',
    bottom: 'auto',
    margin: '0',
    maxHeight: '',
    overflowY: '',
    maxWidth: `calc(100vw - ${String(2 * EDGE)}px)`,
    width: '',
  });
  const box = target.getBoundingClientRect();
  const viewWidth = document.documentElement.clientWidth;
  const viewHeight = window.innerHeight;
  if (matchWidth) style.width = `${String(Math.min(box.width, viewWidth - 2 * EDGE))}px`;
  const width = element.offsetWidth;
  const height = element.offsetHeight;

  const preferred = align === 'end' ? box.right - width : box.left;
  const left = Math.max(EDGE, Math.min(preferred, viewWidth - width - EDGE));

  const below = viewHeight - EDGE - (box.bottom + GAP);
  const above = box.top - GAP - EDGE;
  const goUp = up ? height <= above || above >= below : height > below && above > below;
  const room = Math.max(0, goUp ? above : below);
  const shown = Math.min(height, room);
  if (height > room) {
    style.maxHeight = `${String(room)}px`;
    style.overflowY = 'auto';
  }
  const top = goUp ? box.top - GAP - shown : box.bottom + GAP;

  style.left = `${String(left)}px`;
  style.top = `${String(top)}px`;
  // A transformed ancestor makes `fixed` relative to it: correct by the difference.
  const actual = element.getBoundingClientRect();
  style.left = `${String(2 * left - actual.left)}px`;
  style.top = `${String(2 * top - actual.top)}px`;
}
