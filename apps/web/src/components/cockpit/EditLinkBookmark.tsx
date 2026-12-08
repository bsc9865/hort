import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { bookmarkQuery } from '../../api/bookmarks.js';
import { BookmarkForm } from '../BookmarkForm.js';
import { ErrorAlert } from '../ErrorAlert.js';

/** The bookmark behind a cockpit link, in the usual edit form. */
export function EditLinkBookmark({
  bookmarkId,
  onSaved,
  onCancel,
}: {
  bookmarkId: string;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const bookmark = useQuery(bookmarkQuery(bookmarkId));
  if (bookmark.isError) return <ErrorAlert error={bookmark.error} />;
  if (!bookmark.data) return <p className="text-sm text-muted">{t('common.loading')}</p>;
  return <BookmarkForm bookmark={bookmark.data} onSaved={onSaved} onCancel={onCancel} />;
}
