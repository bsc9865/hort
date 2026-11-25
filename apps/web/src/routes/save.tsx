import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { meQuery } from '../api/auth.js';
import { BookmarkForm } from '../components/BookmarkForm.js';
import { Button } from '../components/Button.js';
import { ToastProvider } from '../components/Toast.js';
import { sharedLink } from '../lib/share.js';

/**
 * Compact save page for the bookmarklet (and anything else that can open a URL):
 * /save?url=…&title=… opens the save form prefilled, in a small popup window.
 */
export const Route = createFileRoute('/save')({
  validateSearch: z.object({
    url: z.string().max(4096).optional().catch(undefined),
    title: z.string().max(500).optional().catch(undefined),
    // Web Share Target (manifest.webmanifest): apps often send the link inside the text.
    text: z.string().max(4096).optional().catch(undefined),
  }),
  beforeLoad: async ({ context, location }) => {
    const user = await context.queryClient.query({ ...meQuery, staleTime: 'static' });
    if (!user) throw redirect({ to: '/login', search: { redirect: location.href } });
  },
  component: SavePage,
});

/** Closes the popup; browsers ignore this for windows not opened by a script. */
function closeWindow() {
  window.close();
}

function SavePage() {
  const { t } = useTranslation();
  const { url, title } = sharedLink(Route.useSearch());
  const navigate = useNavigate();
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!saved) return undefined;
    const timer = window.setTimeout(closeWindow, 1500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [saved]);

  return (
    <ToastProvider>
      <main id="main" className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
        <p className="text-lg font-bold tracking-tight">{t('app.name')}</p>
        <h1 className="text-xl font-semibold">{t('save.title')}</h1>
        {saved ? (
          <div className="flex flex-col gap-4">
            <p role="status" className="rounded-md border border-accent bg-bg p-3">
              {t('save.saved')}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={closeWindow}>{t('save.close')}</Button>
              <Link
                to="/library"
                className="rounded-md px-4 py-2 text-sm font-medium hover:bg-surface"
              >
                {t('save.openLibrary')}
              </Link>
            </div>
          </div>
        ) : (
          <BookmarkForm
            initial={{ url, title }}
            onSaved={() => {
              setSaved(true);
            }}
            onCancel={() => {
              closeWindow();
              // Still here: the page was not opened as a popup.
              void navigate({ to: '/' });
            }}
          />
        )}
      </main>
    </ToastProvider>
  );
}
