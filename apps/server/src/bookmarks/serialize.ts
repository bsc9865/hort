import type { BookmarkRow } from '@hort/db';
import type { Bookmark } from '@hort/shared';
import { assetUrl } from '../assets/store.js';
import { NO_RELATIONS, type BookmarkRelations } from './relations.js';

/** Database row → public API representation. */
export function toApiBookmark(
  row: BookmarkRow,
  relations: BookmarkRelations = NO_RELATIONS,
): Bookmark {
  return {
    id: row.id,
    url: row.url,
    title: row.title,
    description: row.description,
    note: row.note,
    type: row.type,
    status: row.status,
    readState: row.readState,
    pinned: row.pinned,
    source: row.source,
    faviconUrl: assetUrl(row.faviconAssetId),
    previewImageUrl: assetUrl(row.previewImageAssetId),
    metadataState: row.metadataState,
    tags: relations.tags,
    suggestedTags: relations.suggestedTags,
    collectionPaths: relations.collectionPaths,
    collections: relations.collections,
    cockpitPlacements: relations.cockpitPlacements,
    linkCheck: relations.linkCheck,
    archive: relations.archive,
    readProgress: relations.readProgress,
    openCount: row.openCount,
    lastOpenedAt: row.lastOpenedAt?.toISOString() ?? null,
    trashedAt: row.status === 'trashed' ? (row.trashedAt?.toISOString() ?? null) : null,
    remindAt: row.remindAt?.toISOString() ?? null,
    watch: relations.watch,
    summary: relations.summary,
    file:
      row.fileId && row.fileName
        ? {
            name: row.fileName,
            mimeType: row.fileMime ?? 'application/octet-stream',
            size: row.fileSize ?? 0,
            url: `/api/bookmarks/${row.id}/file`,
            color: row.fileColor,
          }
        : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
