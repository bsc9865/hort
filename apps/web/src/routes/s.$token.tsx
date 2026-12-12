import type { PublicLink, PublicShare } from '@hort/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiRequestError } from '../api/client.js';
import { publicShareQuery, unlockShare } from '../api/shares.js';
import { Button } from '../components/Button.js';
import { ErrorAlert } from '../components/ErrorAlert.js';
import { LanguageSwitcher } from '../components/LanguageSwitcher.js';
import { TextField } from '../components/TextField.js';
import { Markdown } from '../lib/markdown.js';
import { GRID_COLUMNS, PALETTE_BORDER_TOP } from '../lib/palette.js';
import { LogoMark } from '../components/Logo.js';
import { hostname, siteLetter } from '../lib/url.js';

/** Public read-only view of a shared collection or cockpit tab (no sign-in, ADR 0025). */
export const Route = createFileRoute('/s/$token')({ component: SharedPage });

const storageKey = (token: string) => `hort.share.${token}`;

/** The unlock grant survives reloads in this tab only (and never breaks the page). */
function readAccess(token: string): string | null {
  try {
    return sessionStorage.getItem(storageKey(token));
  } catch {
    // Storage blocked (private mode, settings): ask for the password again instead.
    return null;
  }
}

function storeAccess(token: string, access: string) {
  try {
    sessionStorage.setItem(storageKey(token), access);
  } catch {
    // Storage blocked: the grant still works for this page view.
  }
}

function SharedPage() {
  const { t } = useTranslation();
  const { token } = Route.useParams();
  const [access, setAccess] = useState(() => readAccess(token));
  const share = useQuery(publicShareQuery(token, access));
  const code = share.error instanceof ApiRequestError ? share.error.code : null;

  return (
    <div className="flex min-h-screen flex-col">
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        {share.isPending ? <p className="text-muted">{t('common.loading')}</p> : null}
        {code === 'NOT_FOUND' ? (
          <Message title={t('shares.notFoundTitle')} text={t('shares.notFoundText')} />
        ) : null}
        {code === 'PASSWORD_REQUIRED' ? (
          <PasswordForm
            token={token}
            onUnlocked={(grant) => {
              storeAccess(token, grant);
              setAccess(grant);
            }}
          />
        ) : null}
        {share.error && code !== 'NOT_FOUND' && code !== 'PASSWORD_REQUIRED' ? (
          <ErrorAlert error={share.error} />
        ) : null}
        {share.data ? <SharedContent share={share.data} /> : null}
      </main>
      <footer className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-sm text-muted">
        <span className="flex items-center gap-2">
          <LogoMark className="size-5" />
          {t('shares.publicFooter')}
        </span>
        <LanguageSwitcher compact />
      </footer>
    </div>
  );
}

function Message({ title, text }: { title: string; text: string }) {
  return (
    <div className="mx-auto max-w-md py-12 text-center">
      <h1 className="mb-2 text-2xl font-semibold">{title}</h1>
      <p className="text-muted">{text}</p>
    </div>
  );
}

function PasswordForm({
  token,
  onUnlocked,
}: {
  token: string;
  onUnlocked: (access: string) => void;
}) {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setWrong(false);
    try {
      onUnlocked((await unlockShare(token, password)).access);
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.code === 'INVALID_CREDENTIALS')
        setWrong(true);
      else setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        void onSubmit(event);
      }}
      className="mx-auto flex max-w-sm flex-col gap-4 py-12"
    >
      <h1 className="text-2xl font-semibold">{t('shares.lockedTitle')}</h1>
      <p className="text-muted">{t('shares.lockedText')}</p>
      <ErrorAlert error={error} />
      <TextField
        label={t('auth.password')}
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
        }}
        error={wrong ? t('shares.wrongPassword') : undefined}
      />
      <Button type="submit" disabled={busy || password === ''}>
        {t('shares.unlock')}
      </Button>
    </form>
  );
}

const matches = (link: PublicLink, needle: string) =>
  needle === '' ||
  [link.title, link.url, link.description, link.note ?? '', ...(link.tags ?? [])].some((text) =>
    text.toLowerCase().includes(needle),
  );

function SharedContent({ share }: { share: PublicShare }) {
  const { t } = useTranslation();
  const id = useId();
  const [filter, setFilter] = useState('');
  const needle = filter.trim().toLowerCase();
  const total =
    share.kind === 'collection'
      ? share.sections.reduce((sum, section) => sum + section.links.length, 0)
      : share.groups.reduce((sum, group) => sum + group.links.length, 0);

  // Filter first (render stays pure), then count what is left.
  const sections =
    share.kind === 'collection'
      ? share.sections.map((section) => ({
          ...section,
          links: section.links.filter((link) => matches(link, needle)),
        }))
      : [];
  const groups =
    share.kind === 'tab'
      ? share.groups.map((group) => ({
          ...group,
          links: group.links
            .filter((link) => matches(link, needle))
            .sort((a, b) => (group.sortMode === 'alpha' ? a.title.localeCompare(b.title) : 0)),
        }))
      : [];
  const shown = [...sections, ...groups].reduce((sum, item) => sum + item.links.length, 0);
  const body =
    share.kind === 'collection' ? (
      <div className="flex flex-col gap-6">
        {sections.map((section) => {
          const { links } = section;
          if (links.length === 0 && (needle !== '' || section.path !== '')) return null;
          const name = section.path === '' ? share.title : section.path;
          return (
            <section key={section.path} aria-labelledby={`${id}-${section.path}`}>
              <h2 id={`${id}-${section.path}`} className="mb-2 text-lg font-semibold">
                {section.path === '' ? t('shares.mainSection') : section.path}
              </h2>
              <LinkList links={links} label={t('shares.linksLabel', { name })} />
            </section>
          );
        })}
      </div>
    ) : (
      <div className={`grid gap-4 ${GRID_COLUMNS[share.columns] ?? GRID_COLUMNS[3] ?? ''}`}>
        {Array.from({ length: share.columns }, (_, index) => (
          <div key={index} className="flex flex-col gap-4">
            {groups
              .filter((group) => group.column === index + 1)
              .map((group, groupIndex) => {
                const { links } = group;
                const headingId = `${id}-g${String(index)}-${String(groupIndex)}`;
                return (
                  <section
                    key={`${group.name}-${String(groupIndex)}`}
                    aria-labelledby={headingId}
                    className={`rounded-xl border border-border bg-surface p-4 ${group.color ? `border-t-4 ${PALETTE_BORDER_TOP[group.color]}` : ''}`}
                  >
                    <h2 id={headingId} className="mb-2 font-semibold">
                      {group.name}
                    </h2>
                    <LinkList
                      links={links}
                      label={t('shares.linksLabel', { name: group.name })}
                      compact
                    />
                  </section>
                );
              })}
          </div>
        ))}
      </div>
    );

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold break-words">{share.title}</h1>
      {total > 0 ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-filter`} className="sr-only">
            {t('shares.filter')}
          </label>
          <input
            id={`${id}-filter`}
            type="search"
            placeholder={t('shares.filter')}
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value);
            }}
            className="w-full max-w-sm rounded-md border border-border bg-surface px-3 py-2 text-sm"
          />
        </div>
      ) : (
        <p className="text-muted">{t('shares.emptyShare')}</p>
      )}
      {share.truncated ? (
        <p role="status" className="text-sm text-muted">
          {t('shares.truncated', { count: total })}
        </p>
      ) : null}
      {body}
      {total > 0 && shown === 0 ? (
        <p role="status" className="text-muted">
          {t('shares.noMatches')}
        </p>
      ) : null}
    </div>
  );
}

function LinkList({
  links,
  label,
  compact = false,
}: {
  links: PublicLink[];
  label: string;
  compact?: boolean;
}) {
  return (
    <ul aria-label={label} className={compact ? 'flex flex-col gap-1.5' : 'flex flex-col gap-3'}>
      {links.map((link, index) => (
        <li key={`${link.url}-${String(index)}`} className="flex gap-3">
          {link.faviconUrl ? (
            <img src={link.faviconUrl} alt="" className="mt-0.5 size-5 shrink-0" loading="lazy" />
          ) : (
            <span
              aria-hidden="true"
              className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded bg-border text-xs font-semibold"
            >
              {siteLetter(link.url, link.title)}
            </span>
          )}
          <div className="min-w-0">
            <a
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium break-words hover:underline"
            >
              {link.title}
            </a>
            {compact ? null : (
              <>
                <p className="truncate text-sm text-muted">{hostname(link.url)}</p>
                {link.description ? <p className="text-sm">{link.description}</p> : null}
              </>
            )}
            {link.tags && link.tags.length > 0 ? (
              <p className="text-xs text-muted">{link.tags.map((tag) => `#${tag}`).join(' ')}</p>
            ) : null}
            {link.note ? <Markdown text={link.note} className="mt-1 text-sm" /> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
