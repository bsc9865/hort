import { useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { meQuery } from '../api/auth.js';
import { Dialog } from '../components/Dialog.js';
import { ErrorAlert } from '../components/ErrorAlert.js';
import { HelpIcon } from '../components/icons.js';
import { GuideContent } from './GuideContent.js';
import { chapterOf } from './guide.js';
import { guideLang, useGuide } from './sources.js';
import { HELP_TOPICS, type HelpTopic } from './topics.js';

/**
 * The small ? next to a heading (ADR 0104): opens the matching part of the guide in a side
 * panel, so nobody loses their place. `label` names what it explains ("Help: Import").
 */
export function HelpButton({ topic, label }: { topic: HelpTopic; label: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => {
    setOpen(false);
  }, []);
  return (
    <>
      <button
        type="button"
        aria-label={t('help.about', { topic: label })}
        title={t('help.about', { topic: label })}
        aria-haspopup="dialog"
        data-help={topic}
        onClick={() => {
          setOpen(true);
        }}
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface-muted hover:text-accent-ink"
      >
        <HelpIcon className="size-[1.15rem]" />
      </button>
      <Dialog open={open} onClose={close} title={t('help.about', { topic: label })} side>
        <HelpPanel topic={topic} onClose={close} />
      </Dialog>
    </>
  );
}

function HelpPanel({ topic, onClose }: { topic: HelpTopic; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const { data: user } = useSuspenseQuery(meQuery);
  const isAdmin = user?.role === 'admin';
  const lang = guideLang(i18n.resolvedLanguage);
  const { doc, section } = HELP_TOPICS[topic];
  const id = section[lang];
  const guide = useGuide(doc, lang);
  const found = guide.data?.sections.find((item) => item.id === id);
  // A chapter shows with its sections; a section on its own.
  const sections = found
    ? found.level === 2 && guide.data
      ? chapterOf(guide.data, id)
      : [found]
    : [];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded-full border border-border px-4 py-1.5 text-sm font-medium hover:bg-surface-muted"
        >
          {t('help.close')}
        </button>
        <Link
          to="/help"
          search={{ doc, lang, section: id }}
          onClick={onClose}
          className="rounded-full px-4 py-1.5 text-sm font-medium text-accent-ink underline"
        >
          {t('help.openGuide')}
        </Link>
      </div>
      <ErrorAlert error={guide.error} />
      {guide.data ? (
        <GuideContent
          sections={sections}
          doc={doc}
          lang={lang}
          isAdmin={isAdmin}
          onNavigate={onClose}
          headingOffset={1}
        />
      ) : (
        <p role="status" className="text-muted">
          {t('help.loading')}
        </p>
      )}
    </div>
  );
}
