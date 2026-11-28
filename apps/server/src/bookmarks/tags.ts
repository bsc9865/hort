import {
  and,
  bookmarkTags,
  eq,
  inArray,
  tags,
  tagSuggestions,
  uuidv7,
  type DbExecutor,
} from '@hort/db';
import { tagKey } from '@hort/shared';

/**
 * Ids for tag names of a user: existing tags are matched case-insensitively (Unicode-aware),
 * missing ones are created with the given spelling.
 */
export function resolveTagIds(db: DbExecutor, userId: string, names: string[]): string[] {
  if (names.length === 0) return [];
  const existing = new Map(
    db
      .select({ id: tags.id, name: tags.name })
      .from(tags)
      .where(eq(tags.userId, userId))
      .all()
      .map((tag) => [tagKey(tag.name), tag.id]),
  );
  return names.map((name) => {
    const key = tagKey(name);
    let id = existing.get(key);
    if (!id) {
      id = uuidv7();
      db.insert(tags).values({ id, userId, name }).run();
      existing.set(key, id);
    }
    return id;
  });
}

/**
 * Replaces the user-set tags of a bookmark. Links added by AI or rules that are not in the
 * new list are removed too: the list is what the user sees and edits.
 */
export function setBookmarkTags(
  db: DbExecutor,
  userId: string,
  bookmarkId: string,
  names: string[],
): void {
  const wanted = resolveTagIds(db, userId, names);
  const current = db
    .select({ tagId: bookmarkTags.tagId })
    .from(bookmarkTags)
    .where(eq(bookmarkTags.bookmarkId, bookmarkId))
    .all()
    .map((row) => row.tagId);
  const remove = current.filter((id) => !wanted.includes(id));
  if (remove.length > 0) {
    db.delete(bookmarkTags)
      .where(and(eq(bookmarkTags.bookmarkId, bookmarkId), inArray(bookmarkTags.tagId, remove)))
      .run();
  }
  const add = wanted.filter((id) => !current.includes(id));
  if (add.length > 0) {
    db.insert(bookmarkTags)
      .values(add.map((tagId) => ({ bookmarkId, tagId, origin: 'user' as const, confirmed: true })))
      .run();
  }
  // A suggestion the user typed in is settled (it does not come back if the tag is removed).
  if (names.length > 0) {
    db.delete(tagSuggestions)
      .where(
        and(
          eq(tagSuggestions.bookmarkId, bookmarkId),
          eq(tagSuggestions.state, 'open'),
          inArray(tagSuggestions.key, names.map(tagKey)),
        ),
      )
      .run();
  }
}
