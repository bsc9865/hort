import { afterEach, describe, expect, it } from 'vitest';
import { placeFloating } from './use-floating.js';

const VIEW = { width: 400, height: 600 };

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  };
}

/** An anchor at the given place and a panel of the given natural size (jsdom has no layout). */
function setup(anchor: DOMRect, size: { width: number; height: number }) {
  Object.defineProperty(document.documentElement, 'clientWidth', {
    configurable: true,
    value: VIEW.width,
  });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: VIEW.height });
  const target = document.createElement('button');
  target.getBoundingClientRect = () => anchor;
  const panel = document.createElement('div');
  Object.defineProperty(panel, 'offsetWidth', { get: () => size.width });
  Object.defineProperty(panel, 'offsetHeight', { get: () => size.height });
  // Where `fixed` puts it: exactly at its left/top (no transformed ancestor).
  panel.getBoundingClientRect = () =>
    rect(parseFloat(panel.style.left), parseFloat(panel.style.top), size.width, size.height);
  document.body.append(target, panel);
  return panel;
}

afterEach(() => {
  document.body.replaceChildren();
});

const OPTIONS = { align: 'end', up: false, matchWidth: false } as const;

describe('placeFloating', () => {
  it('opens below, lined up with the anchor’s right edge', () => {
    const panel = setup(rect(300, 100, 40, 40), { width: 200, height: 100 });
    placeFloating(document.querySelector('button') as HTMLElement, panel, OPTIONS);
    expect(panel.style.position).toBe('fixed');
    expect(panel.style.left).toBe('140px');
    expect(panel.style.top).toBe('144px');
    expect(panel.style.maxHeight).toBe('');
  });

  it('moves sideways instead of leaving the window on the left', () => {
    const panel = setup(rect(20, 100, 40, 40), { width: 240, height: 100 });
    placeFloating(document.querySelector('button') as HTMLElement, panel, OPTIONS);
    expect(panel.style.left).toBe('8px');
  });

  it('opens upwards when there is more room above', () => {
    const panel = setup(rect(300, 500, 40, 40), { width: 200, height: 300 });
    placeFloating(document.querySelector('button') as HTMLElement, panel, OPTIONS);
    expect(panel.style.top).toBe('196px');
  });

  it('scrolls when neither side has room', () => {
    const panel = setup(rect(300, 250, 40, 40), { width: 200, height: 500 });
    placeFloating(document.querySelector('button') as HTMLElement, panel, OPTIONS);
    // Below: 600 - 8 - (290 + 4) = 298 px; above: 250 - 4 - 8 = 238 px.
    expect(panel.style.top).toBe('294px');
    expect(panel.style.maxHeight).toBe('298px');
    expect(panel.style.overflowY).toBe('auto');
  });

  it('takes the anchor’s width for suggestion lists', () => {
    const panel = setup(rect(50, 100, 300, 40), { width: 300, height: 100 });
    placeFloating(document.querySelector('button') as HTMLElement, panel, {
      align: 'start',
      up: false,
      matchWidth: true,
    });
    expect(panel.style.width).toBe('300px');
    expect(panel.style.left).toBe('50px');
  });
});
