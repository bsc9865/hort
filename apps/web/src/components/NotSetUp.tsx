import { Link } from '@tanstack/react-router';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

/** A settings category whose feature the server has not set up yet: say so instead of nothing. */
export function NotSetUp({
  title,
  text,
  isAdmin,
}: {
  title: string;
  text: string;
  isAdmin: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-6"
    >
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      <p className="text-sm text-muted">{text}</p>
      {isAdmin ? (
        <Link
          to="/settings"
          search={{ section: 'admin' }}
          className="self-start text-sm text-accent-ink underline"
        >
          {t('pages.settings.notSetUp.adminLink')}
        </Link>
      ) : (
        <p className="text-sm text-muted">{t('pages.settings.notSetUp.askAdmin')}</p>
      )}
    </section>
  );
}
