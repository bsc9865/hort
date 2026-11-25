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
      // Wait for the new route to render its heading.
      requestAnimationFrame(() => {
        const heading = document.querySelector('#main h1')?.textContent.trim();
        const title = heading ? `${heading} – ${t('app.name')}` : t('app.name');
        document.title = title;
        if (moveFocus) {
          // Never steal focus from something the user already focused in the new page.
          const userFocusedContent = document
            .querySelector('#main')
            ?.contains(document.activeElement);
          if (!userFocusedContent) topRef.current?.focus({ preventScroll: true });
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
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </div>
    </>
  );
}
