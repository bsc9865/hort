import { CUSTOM_CSS_MAX } from '@hort/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { settingsKeys, settingsQuery, updateSettings } from '../api/settings.js';
import {
  ACCENTS,
  getAccent,
  getContrast,
  setAccent,
  setContrast,
  type Accent,
} from '../lib/appearance.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { useToast } from './Toast.js';

const SWATCH: Record<Accent, string> = {
  petrol: '#0e7c6b',
  amber: '#d97706',
  blue: '#2563eb',
  green: '#16a34a',
  purple: '#9333ea',
  rose: '#e11d48',
};

/** Accent color and contrast of this device (ADR 0059). */
export function AppearanceOptions() {
  const { t } = useTranslation();
  const [accent, setAccentState] = useState(getAccent);
  const [more, setMore] = useState(getContrast() === 'more');
  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t('appearance.accent')}</legend>
        <div className="flex flex-wrap gap-4">
          {ACCENTS.map((value) => (
            <label key={value} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="accent"
                checked={accent === value}
                onChange={() => {
                  setAccent(value);
                  setAccentState(value);
                }}
              />
              <span
                aria-hidden="true"
                className="size-3 rounded-full"
                style={{ backgroundColor: SWATCH[value] }}
              />
              {t(`appearance.accents.${value}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={more}
          onChange={(event) => {
            setContrast(event.target.checked ? 'more' : 'normal');
            setMore(event.target.checked);
          }}
        />
        {t('appearance.moreContrast')}
      </label>
    </>
  );
}

/** Own CSS of the account, loaded after Hort's styles; saved on the server. */
export function CustomCssEditor() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const id = useId();
  const hintId = useId();
  const settings = useQuery(settingsQuery);
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? settings.data?.customCss ?? '';
  const save = useMutation({
    mutationFn: (css: string) => updateSettings({ customCss: css }),
    onSuccess: (data) => {
      queryClient.setQueryData(settingsKeys.all, data);
      setDraft(null);
      toast(t('appearance.cssSaved'));
    },
  });
  // Most people never need it: folded away unless a stylesheet is set (ADR 0091).
  return (
    <details className="text-sm" open={(settings.data?.customCss ?? '') !== ''}>
      <summary className="cursor-pointer py-1 font-medium text-fg-secondary">
        {t('appearance.advanced')}
      </summary>
      <div className="mt-2 flex flex-col gap-1">
        <label htmlFor={id} className="text-sm font-medium">
          {t('appearance.customCss')}
        </label>
        <textarea
          id={id}
          rows={5}
          spellCheck={false}
          maxLength={CUSTOM_CSS_MAX}
          value={value}
          aria-describedby={hintId}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
          className="rounded-md border border-border bg-surface px-3 py-2 font-mono text-xs"
          placeholder=":root { --accent: #0f766e; }"
        />
        <p id={hintId} className="text-xs text-muted">
          {t('appearance.customCssHint')}
        </p>
        <ErrorAlert error={save.error} />
        <Button
          variant="secondary"
          className="self-start px-3 py-1.5"
          disabled={save.isPending || draft === null}
          onClick={() => {
            save.mutate(value);
          }}
        >
          {t('appearance.saveCss')}
        </Button>
      </div>
    </details>
  );
}

/** A short, stable hash so a changed stylesheet gets a new URL (cache busting). */
function hash(text: string): string {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/**
 * Loads the account's own CSS as a same-origin stylesheet (the CSP allows no inline styles).
 * `?nocss` in the address skips it, in case the CSS made the page unusable.
 */
export function CustomCssLoader() {
  const css = useQuery(settingsQuery).data?.customCss ?? '';
  useEffect(() => {
    if (css.trim() === '' || new URLSearchParams(window.location.search).has('nocss')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `/api/settings/custom.css?v=${hash(css)}`;
    link.dataset.hortCustomCss = '';
    document.head.append(link);
    return () => {
      link.remove();
    };
  }, [css]);
  return null;
}
