/** Starting the introduction from anywhere (help page, command palette): the host listens. */
const EVENT = 'hort:start-tour';

export function startTour(): void {
  window.dispatchEvent(new Event(EVENT));
}

export function onStartTour(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  return () => {
    window.removeEventListener(EVENT, listener);
  };
}
