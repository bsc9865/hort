import { useEffect } from 'react';

const EVENT = 'hort:add-bookmark';

/** Asks the app shell to open the "Add bookmark" dialog (e.g. from the welcome screen). */
export function requestAddBookmark(): void {
  window.dispatchEvent(new Event(EVENT));
}

/** The app shell opens its dialog when something requests it. */
export function useAddBookmarkRequests(open: () => void): void {
  useEffect(() => {
    window.addEventListener(EVENT, open);
    return () => {
      window.removeEventListener(EVENT, open);
    };
  }, [open]);
}
