import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from './LanguageSwitcher.js';
import { LogoMark } from './Logo.js';

/** Centered card layout for the signed-out pages. */
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 px-4 py-12">
      <main id="main" className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <LogoMark className="size-12" />
          <p className="font-display text-[1.75rem] leading-none font-bold tracking-[-0.02em]">
            <span aria-hidden="true">hort</span>
            <span className="sr-only">{t('app.name')}</span>
          </p>
          <p className="text-sm text-muted">{t('app.tagline')}</p>
        </div>
        <div className="rounded-2xl border border-border bg-surface p-6 shadow-sm md:p-8">
          <h1 className="mb-4 font-sans text-xl font-semibold tracking-normal">{title}</h1>
          {children}
        </div>
      </main>
      <LanguageSwitcher compact />
    </div>
  );
}
