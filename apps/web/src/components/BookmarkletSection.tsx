import { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkletCode } from '../lib/bookmarklet.js';
import { Button } from './Button.js';
import { useToast } from './Toast.js';
import { useServerOrigin } from '../lib/server-origin.js';
import { HelpButton } from '../help/HelpButton.js';

/** Settings section: the bookmarklet to drag into the bookmarks bar, and its code to copy. */
export function BookmarkletSection() {
  const { t } = useTranslation();
  const toast = useToast();
  const codeId = useId();
  const hintId = useId();
  const linkRef = useRef<HTMLAnchorElement>(null);
  const code = bookmarkletCode(useServerOrigin());

  // React refuses javascript: URLs in JSX (a safety measure), so the href is set directly.
  useEffect(() => {
    linkRef.current?.setAttribute('href', code);
  }, [code]);

  return (
    <section
      id="bookmarklet"
      aria-labelledby="bookmarklet-title"
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-6"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="bookmarklet-title" className="text-lg font-semibold">
          {t('bookmarklet.title')}
        </h2>
        <HelpButton topic="bookmarklet" label={t('bookmarklet.title')} />
      </div>
      <p id={hintId} className="text-sm text-muted">
        {t('bookmarklet.intro')}
      </p>
      <p>
        <a
          ref={linkRef}
          // Replaced by the bookmarklet code after mount (see above).
          href="#bookmarklet"
          aria-describedby={hintId}
          className="inline-block cursor-grab rounded-md border border-accent px-3 py-1.5 text-sm font-medium"
          onClick={(event) => {
            // Clicking it here would save the settings page; it belongs in the bookmarks bar.
            event.preventDefault();
            toast(t('bookmarklet.dragHint'));
          }}
        >
          {t('bookmarklet.linkText')}
        </a>
      </p>
      {/* The code is for those who build the bookmark by hand: folded away. */}
      <details className="text-sm">
        <summary className="cursor-pointer text-fg-secondary">{t('bookmarklet.showCode')}</summary>
        <div className="mt-2 flex flex-col gap-1">
          <label htmlFor={codeId} className="text-sm font-medium">
            {t('bookmarklet.codeLabel')}
          </label>
          <textarea
            id={codeId}
            readOnly
            rows={3}
            value={code}
            onFocus={(event) => {
              event.target.select();
            }}
            className="rounded-md border border-border bg-bg px-2 py-1.5 font-mono text-xs break-all"
          />
          <Button
            variant="secondary"
            className="self-start"
            onClick={() => {
              void navigator.clipboard.writeText(code).then(
                () => {
                  toast(t('bookmarklet.copied'));
                },
                () => {
                  document.getElementById(codeId)?.focus();
                },
              );
            }}
          >
            {t('bookmarklet.copy')}
          </Button>
        </div>
      </details>
    </section>
  );
}
