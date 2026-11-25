import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from './LanguageSwitcher.js';

/** Centered card layout for the signed-out pages. */
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 px-4 py-12">
      <main id="main" className="w-full max-w-sm">
        <p className="mb-6 text-center text-2xl font-bold tracking-tight">
          {t('app.name')}
          <span className="mt-1 block text-sm font-normal text-muted">{t('app.tagline')}</span>
        </p>
        <div className="rounded-xl border border-border bg-surface p-6 shadow-sm">
          <h1 className="mb-4 text-xl font-semibold">{title}</h1>
          {children}
        </div>
      </main>
      <LanguageSwitcher compact />
    </div>
  );
}
