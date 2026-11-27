import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { sharedWithMeQuery } from '../api/sharing.js';
import { PALETTE_BG } from '../lib/palette.js';

/** Sidebar list of collections other people shared with you (hidden when there are none). */
export function SharedNav() {
  const { t } = useTranslation();
  const shared = useQuery(sharedWithMeQuery);
  if (!shared.data || shared.data.length === 0) return null;
  return (
    <nav aria-labelledby="shared-with-me" className="mt-4 flex flex-col gap-1">
      <h2 id="shared-with-me" className="text-sm font-semibold text-muted uppercase">
        {t('sharedWithMe.title')}
      </h2>
      <ul className="flex flex-col gap-0.5 text-sm">
        {shared.data.map((collection) => (
          <li key={collection.id}>
            <Link
              to="/shared/$collectionId"
              params={{ collectionId: collection.id }}
              className="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-bg aria-[current=page]:bg-accent/15"
            >
              <span
                aria-hidden="true"
                className={`h-2.5 w-2.5 shrink-0 rounded-full border border-border ${collection.color ? PALETTE_BG[collection.color] : ''}`}
              />
              <span className="min-w-0 flex-1 truncate">{collection.name}</span>
              <span className="text-xs text-muted">{collection.bookmarks}</span>
            </Link>
            <span className="sr-only">
              {t('sharedWithMe.ownerShort', { owner: collection.ownerEmail })}
            </span>
          </li>
        ))}
      </ul>
    </nav>
  );
}
