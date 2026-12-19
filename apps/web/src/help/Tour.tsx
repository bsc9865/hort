import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isApple } from '../lib/hotkeys.js';

/** What a step points at: an element with this `data-tour` value (the first visible one). */
type Target = 'add' | 'library' | 'search' | 'palette';

interface Step {
  id: 'welcome' | 'add' | 'cockpit' | 'library' | 'search' | 'palette';
  target?: Target;
  animation?: 'drag' | 'sort';
}

export const TOUR_STEPS: Step[] = [
  { id: 'welcome' },
  { id: 'add', target: 'add' },
  { id: 'cockpit', animation: 'drag' },
  { id: 'library', target: 'library', animation: 'sort' },
  { id: 'search', target: 'search' },
  { id: 'palette', target: 'palette' },
];

const CARD_WIDTH = 352; // 22rem

/** From md up the card sits next to its element; below it sits at the bottom. */
const isWide = () =>
  typeof globalThis.matchMedia === 'function' &&
  globalThis.matchMedia('(min-width: 48rem)').matches;
const GAP = 12;
const PAD = 6;

function findTarget(target: Target | undefined): DOMRect | null {
  if (!target) return null;
  for (const element of document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`)) {
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return rect;
  }
  return null;
}

/**
 * The short introduction (ADR 0104): six steps on the real interface. The element a step talks
 * about is lit up; where it is not on screen (phones) the card sits at the bottom. Esc skips,
 * the arrow keys page through, Tab stays inside the card.
 */
export function Tour({ onFinish }: { onFinish: (completed: boolean) => void }) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [wide, setWide] = useState(isWide);
  const card = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const textId = useId();
  const step = TOUR_STEPS[index] ?? TOUR_STEPS[0];
  const last = index === TOUR_STEPS.length - 1;

  const measure = useCallback(() => {
    setWide(isWide());
    setRect(findTarget(step?.target));
  }, [step]);

  // Measured once the page has laid out, and again when it moves.
  useEffect(() => {
    const frame = requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [measure]);

  // Each step starts with the reader on its title.
  useEffect(() => {
    card.current?.querySelector<HTMLElement>('h2')?.focus();
  }, [index]);

  const next = useCallback(() => {
    if (last) onFinish(true);
    else setIndex((value) => value + 1);
  }, [last, onFinish]);
  const back = useCallback(() => {
    setIndex((value) => Math.max(0, value - 1));
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onFinish(false);
      } else if (event.key === 'ArrowRight' && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
        next();
      } else if (event.key === 'ArrowLeft' && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
        back();
      } else if (event.key === 'Tab' && card.current) {
        // Keep keyboard focus inside the card while the tour is open.
        const focusable = [
          ...card.current.querySelectorAll<HTMLElement>('button, [tabindex="-1"]'),
        ].filter((element) => element.tagName === 'BUTTON');
        const first = focusable[0];
        const lastButton = focusable.at(-1);
        if (!card.current.contains(document.activeElement)) {
          event.preventDefault();
          first?.focus();
        } else if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          lastButton?.focus();
        } else if (!event.shiftKey && document.activeElement === lastButton) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
    };
  }, [next, back, onFinish]);

  if (!step) return null;
  // Next to its element on computers; at the bottom on phones or when there is nothing to show.
  const anchored = wide && rect !== null;
  let position: { top: number; left: number } | null = null;
  if (anchored) {
    const below = rect.bottom + GAP + PAD;
    const fitsBelow = below + 280 < window.innerHeight;
    position = {
      top: fitsBelow ? below : Math.max(GAP, rect.top - GAP - PAD - 300),
      left: Math.min(
        Math.max(GAP, rect.left + rect.width / 2 - CARD_WIDTH / 2),
        window.innerWidth - CARD_WIDTH - GAP,
      ),
    };
  }
  const keys = { mod: isApple() ? '⌘' : t('tour.ctrl') };

  return (
    <div className="fixed inset-0 z-50">
      {/* Blocks the page while the tour is open; the light hole shows the element. */}
      <div aria-hidden="true" className="absolute inset-0" />
      {rect ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-xl shadow-[0_0_0_9999px_rgb(0_0_0/0.55)] ring-2 ring-accent transition-all duration-200 motion-reduce:transition-none"
          style={{
            top: rect.top - PAD,
            left: rect.left - PAD,
            width: rect.width + PAD * 2,
            height: rect.height + PAD * 2,
          }}
        />
      ) : (
        <div aria-hidden="true" className="absolute inset-0 bg-overlay" />
      )}
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        className={
          position
            ? 'absolute flex w-[22rem] flex-col gap-3 rounded-2xl border border-border bg-surface p-5 text-fg shadow-xl'
            : 'absolute inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] mx-auto flex max-w-md flex-col gap-3 rounded-2xl border border-border bg-surface p-5 text-fg shadow-xl md:top-1/2 md:bottom-auto md:-translate-y-1/2'
        }
        style={position ?? undefined}
      >
        <p className="text-xs font-semibold tracking-wide text-accent-ink uppercase">
          {t('tour.progress', { step: index + 1, total: TOUR_STEPS.length })}
        </p>
        <h2 id={titleId} tabIndex={-1} className="text-lg font-semibold outline-none">
          {t(`tour.steps.${step.id}.title`)}
        </h2>
        {step.animation === 'drag' ? <DragAnimation /> : null}
        {step.animation === 'sort' ? <SortAnimation /> : null}
        <p id={textId} className="text-sm text-fg-secondary">
          {t(`tour.steps.${step.id}.text`, keys)}
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              onFinish(false);
            }}
            className="mr-auto rounded-full px-3 py-1.5 text-sm text-muted underline"
          >
            {t('tour.skip')}
          </button>
          {index > 0 ? (
            <button
              type="button"
              onClick={back}
              className="rounded-full border border-border px-4 py-1.5 text-sm font-medium hover:bg-surface-muted"
            >
              {t('tour.back')}
            </button>
          ) : null}
          <button
            type="button"
            onClick={next}
            className="rounded-full bg-accent px-4 py-1.5 text-sm font-semibold text-accent-fg"
          >
            {index === 0 ? t('tour.start') : last ? t('tour.done') : t('tour.next')}
          </button>
        </div>
      </div>
    </div>
  );
}

const box = 'fill-surface stroke-border';
const row = 'fill-surface-muted';

/** A link dragged from one cockpit group into another. */
function DragAnimation() {
  return (
    <svg viewBox="0 0 260 120" className="w-full rounded-lg bg-bg" aria-hidden="true">
      <rect x="10" y="10" width="110" height="100" rx="10" className={box} strokeWidth="1.5" />
      <rect x="128" y="10" width="122" height="100" rx="10" className={box} strokeWidth="1.5" />
      <circle cx="24" cy="26" r="4" className="fill-accent" />
      <rect x="34" y="22" width="50" height="8" rx="4" className="fill-fg-secondary" />
      <circle cx="142" cy="26" r="4" className="fill-amber" />
      <rect x="152" y="22" width="56" height="8" rx="4" className="fill-fg-secondary" />
      <rect x="18" y="66" width="94" height="16" rx="5" className={row} />
      <rect x="136" y="44" width="106" height="16" rx="5" className={row} />
      <g className="tour-drag">
        <rect
          x="18"
          y="44"
          width="94"
          height="16"
          rx="5"
          className="fill-accent-soft stroke-accent"
          strokeWidth="1.5"
        />
        <rect x="26" y="49" width="44" height="6" rx="3" className="fill-accent" />
        <path
          d="M84 50 l0 16 l4 -4 l3 7 l3 -1.5 l-3 -7 l6 0 z"
          className="fill-fg stroke-surface"
          strokeWidth="1"
        />
      </g>
    </svg>
  );
}

/** A collection moved to the top of the list, the others make room. */
function SortAnimation() {
  return (
    <svg viewBox="0 0 260 120" className="w-full rounded-lg bg-bg" aria-hidden="true">
      <rect x="10" y="6" width="240" height="108" rx="10" className={box} strokeWidth="1.5" />
      <g className="tour-sink">
        <rect x="22" y="16" width="216" height="22" rx="6" className={row} />
        <circle cx="36" cy="27" r="4" className="fill-amber" />
        <rect x="48" y="23" width="70" height="8" rx="4" className="fill-fg-secondary" />
      </g>
      <g className="tour-sink">
        <rect x="22" y="44" width="216" height="22" rx="6" className={row} />
        <circle cx="36" cy="55" r="4" className="fill-info-ink" />
        <rect x="48" y="51" width="52" height="8" rx="4" className="fill-fg-secondary" />
      </g>
      <g className="tour-rise">
        <rect
          x="22"
          y="72"
          width="216"
          height="22"
          rx="6"
          className="fill-accent-soft stroke-accent"
          strokeWidth="1.5"
        />
        <circle cx="36" cy="83" r="4" className="fill-accent" />
        <rect x="48" y="79" width="86" height="8" rx="4" className="fill-accent" />
        <path
          d="M200 78 l0 16 l4 -4 l3 7 l3 -1.5 l-3 -7 l6 0 z"
          className="fill-fg stroke-surface"
          strokeWidth="1"
        />
      </g>
    </svg>
  );
}
