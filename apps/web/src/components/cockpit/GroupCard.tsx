import type { DashboardGroup, DashboardItem } from '@hort/shared';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { PALETTE_BG, PALETTE_BORDER_TOP } from '../../lib/palette.js';
import { hostname } from '../../lib/url.js';
import { Button } from '../Button.js';

interface GroupCardProps {
  group: DashboardGroup;
  onAddLink: (group: DashboardGroup) => void;
  onEdit: (group: DashboardGroup) => void;
}

function Link({ item }: { item: DashboardItem }) {
  const { t } = useTranslation();
  const { bookmark } = item;
  const title = bookmark.title || hostname(bookmark.url);
  return (
    <li>
      <a
        href={bookmark.url}
        target="_blank"
        rel="noopener noreferrer"
        data-dashboard-link=""
        className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-bg"
      >
        {bookmark.faviconUrl ? (
          <img src={bookmark.faviconUrl} alt="" className="h-4 w-4 shrink-0" loading="lazy" />
        ) : (
          <span
            aria-hidden="true"
            className="flex h-4 w-4 shrink-0 items-center justify-center rounded-sm bg-border text-[0.6rem] font-semibold uppercase"
          >
            {hostname(bookmark.url).charAt(0)}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {item.color ? (
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${PALETTE_BG[item.color]}`}
          />
        ) : null}
        <span className="sr-only"> {t('bookmarks.opensInNewTab')}</span>
      </a>
    </li>
  );
}

export function GroupCard({ group, onAddLink, onEdit }: GroupCardProps) {
  const { t } = useTranslation();
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className={`rounded-lg border border-border bg-surface ${
        group.color ? `border-t-4 ${PALETTE_BORDER_TOP[group.color]}` : ''
      }`}
    >
      <h2 id={headingId} className="px-3 pt-2.5 pb-1 text-sm font-semibold">
        {group.name}
      </h2>
      {group.items.length > 0 ? (
        <ul className="px-1.5">
          {group.items.map((item) => (
            <Link key={item.id} item={item} />
          ))}
        </ul>
      ) : (
        <p className="px-3 text-sm text-muted">{t('cockpit.emptyGroup')}</p>
      )}
      <div className="flex gap-1 px-1.5 py-1.5">
        <Button
          variant="ghost"
          className="px-2 py-1 text-xs"
          aria-label={t('cockpit.addLinkLabel', { group: group.name })}
          onClick={() => {
            onAddLink(group);
          }}
        >
          + {t('cockpit.addLink')}
        </Button>
        <Button
          variant="ghost"
          className="px-2 py-1 text-xs"
          aria-label={t('cockpit.editGroupLabel', { name: group.name })}
          onClick={() => {
            onEdit(group);
          }}
        >
          {t('cockpit.edit')}
        </Button>
      </div>
    </section>
  );
}
