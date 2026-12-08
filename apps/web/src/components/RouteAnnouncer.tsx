import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * SPA focus management, mimicking a classic page load after client-side navigation:
 * sets `document.title` from the page's <h1>, moves focus back to the top of the page
 * (so the next Tab reaches the skip link) and announces the new page to screen readers.
 */
export function RouteAnnouncer() {
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const topRef = useRef<HTMLDivElement>(null);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    const update = (moveFocus: boolean) => {
      const focusedAtNavigation = document.activeElement;
      // Wait for the new route to render its heading.
      requestAnimationFrame(() => {
        const h1 = document.querySelector('#main h1');
        // Decorations (e.g. a collection's emoji) are aria-hidden: not part of the title.
        const copy = h1?.cloneNode(true) as HTMLElement | undefined;
        for (const hidden of copy?.querySelectorAll('[aria-hidden="true"]') ?? []) hidden.remove();
        const heading = copy?.textContent.trim();
        const title = heading ? `${heading} – ${t('app.name')}` : t('app.name');
        document.title = title;
        if (moveFocus) {
          // Never steal focus the user moved since the navigation started, and never take it
          // out of a field the user is typing in (e.g. the search box navigating to results).
          const current = document.activeElement;
          const userMovedFocus = current !== focusedAtNavigation && current !== document.body;
          const typing =
            current instanceof HTMLElement &&
            (current.isContentEditable ||
              ['INPUT', 'TEXTAREA', 'SELECT'].includes(current.tagName));
          if (!userMovedFocus && !typing) topRef.current?.focus({ preventScroll: true });
          setAnnouncement(title);
        }
      });
    };

    update(false);
    return router.subscribe('onResolved', (event) => {
      update(event.fromLocation !== undefined && event.pathChanged);
    });
  }, [router, t, i18n.language]);

  return (
    <>
      <div ref={topRef} tabIndex={-1} className="outline-none" />
      <div id="route-announcer" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </div>
    </>
  );
}
