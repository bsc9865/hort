import { chat, parseTagAnswer, PROMPT_TAGS_MAX, tagPrompt, type PostJson } from '@hort/ai';
import {
  and,
  bookmarks,
  bookmarkTags,
  eq,
  inArray,
  snapshots,
  sql,
  tags,
  tagSuggestions,
  type DbExecutor,
} from '@hort/db';
import { tagKey, type TagSuggestionDecision } from '@hort/shared';
import type { ProviderConfig } from '@hort/ai';
import { resolveTagIds } from '../bookmarks/tags.js';

/** The person's tag names, most used first (the vocabulary the model should reuse). */
export function tagVocabulary(db: DbExecutor, userId: string): string[] {
  return db
    .select({ name: tags.name })
    .from(tags)
    .leftJoin(bookmarkTags, eq(bookmarkTags.tagId, tags.id))
    .where(eq(tags.userId, userId))
    .groupBy(tags.id)
    .orderBy(sql`count(${bookmarkTags.bookmarkId}) desc`, tags.name)
    .limit(PROMPT_TAGS_MAX)
    .all()
    .map((row) => row.name);
}

function currentTagNames(db: DbExecutor, bookmarkId: string): string[] {
  return db
    .select({ name: tags.name })
    .from(bookmarkTags)
    .innerJoin(tags, eq(tags.id, bookmarkTags.tagId))
    .where(eq(bookmarkTags.bookmarkId, bookmarkId))
    .all()
    .map((row) => row.name);
}

/** Open suggestions per bookmark, without names that meanwhile are tags of it. */
export function openSuggestions(db: DbExecutor, bookmarkIds: string[]): Map<string, string[]> {
  const result = new Map<string, string[]>();
  if (bookmarkIds.length === 0) return result;
  const rows = db
    .select({
      bookmarkId: tagSuggestions.bookmarkId,
      key: tagSuggestions.key,
      name: tagSuggestions.name,
    })
    .from(tagSuggestions)
    .where(and(inArray(tagSuggestions.bookmarkId, bookmarkIds), eq(tagSuggestions.state, 'open')))
    .orderBy(tagSuggestions.createdAt, tagSuggestions.key)
    .all();
  if (rows.length === 0) return result;
  const tagged = new Set(
    db
      .select({ bookmarkId: bookmarkTags.bookmarkId, name: tags.name })
      .from(bookmarkTags)
      .innerJoin(tags, eq(tags.id, bookmarkTags.tagId))
      .where(inArray(bookmarkTags.bookmarkId, [...new Set(rows.map((r) => r.bookmarkId))]))
      .all()
      .map((row) => `${row.bookmarkId}\0${tagKey(row.name)}`),
  );
  for (const row of rows) {
    if (tagged.has(`${row.bookmarkId}\0${row.key}`)) continue;
    const list = result.get(row.bookmarkId) ?? [];
    list.push(row.name);
    result.set(row.bookmarkId, list);
  }
  return result;
}

/**
 * Asks the chat model for tags of one bookmark and stores them as its open suggestions,
 * replacing earlier open ones (ADR 0048). Tags it has and rejected names are left out.
 */
export async function generateTagSuggestions(
  db: DbExecutor,
  userId: string,
  bookmarkId: string,
  provider: ProviderConfig,
  post: PostJson,
): Promise<string[]> {
  const row = db
    .select()
    .from(bookmarks)
    .where(and(eq(bookmarks.id, bookmarkId), eq(bookmarks.userId, userId)))
    .get();
  if (!row) return [];
  const current = currentTagNames(db, bookmarkId);
  const rejected = db
    .select({ name: tagSuggestions.name })
    .from(tagSuggestions)
    .where(and(eq(tagSuggestions.bookmarkId, bookmarkId), eq(tagSuggestions.state, 'rejected')))
    .all()
    .map((r) => r.name);
  const content =
    db
      .select({ text: snapshots.text })
      .from(snapshots)
      .where(and(eq(snapshots.bookmarkId, bookmarkId), eq(snapshots.kind, 'readable')))
      .get()?.text ?? null;
  const vocabulary = tagVocabulary(db, userId);
  const answer = await chat(
    provider,
    post,
    tagPrompt(
      {
        title: row.title,
        description: row.description,
        url: row.url,
        note: row.note,
        content,
        tags: current,
      },
      vocabulary,
    ),
    { json: true },
  );
  const names = parseTagAnswer(answer, { vocabulary, exclude: [...current, ...rejected] });
  db.transaction((tx) => {
    tx.delete(tagSuggestions)
      .where(and(eq(tagSuggestions.bookmarkId, bookmarkId), eq(tagSuggestions.state, 'open')))
      .run();
    if (names.length > 0) {
      const now = Date.now();
      tx.insert(tagSuggestions)
        .values(
          names.map((name, index) => ({
            bookmarkId,
            key: tagKey(name),
            name,
            // Keeps the model's order when reading them back.
            createdAt: new Date(now + index),
          })),
        )
        .onConflictDoNothing()
        .run();
    }
  });
  return names;
}

/**
 * Accepted names become tags of the bookmark (origin `ai`, confirmed by the person); rejected
 * ones are remembered. Returns whether the bookmark's tags changed.
 */
export function decideTagSuggestions(
  db: DbExecutor,
  userId: string,
  bookmarkId: string,
  decision: TagSuggestionDecision,
): boolean {
  return db.transaction((tx) => {
    const accept = decision.accept.filter(
      (name) => !decision.reject.some((other) => tagKey(other) === tagKey(name)),
    );
    let changed = false;
    if (accept.length > 0) {
      const existing = new Set(
        tx
          .select({ tagId: bookmarkTags.tagId })
          .from(bookmarkTags)
          .where(eq(bookmarkTags.bookmarkId, bookmarkId))
          .all()
          .map((r) => r.tagId),
      );
      const add = resolveTagIds(tx, userId, accept).filter((id) => !existing.has(id));
      if (add.length > 0) {
        tx.insert(bookmarkTags)
          .values(
            add.map((tagId) => ({ bookmarkId, tagId, origin: 'ai' as const, confirmed: true })),
          )
          .run();
        changed = true;
      }
      tx.delete(tagSuggestions)
        .where(
          and(
            eq(tagSuggestions.bookmarkId, bookmarkId),
            inArray(tagSuggestions.key, accept.map(tagKey)),
          ),
        )
        .run();
    }
    for (const name of decision.reject) {
      tx.insert(tagSuggestions)
        .values({ bookmarkId, key: tagKey(name), name, state: 'rejected' })
        .onConflictDoUpdate({
          target: [tagSuggestions.bookmarkId, tagSuggestions.key],
          set: { state: 'rejected' },
        })
        .run();
    }
    if (changed) {
      tx.update(bookmarks).set({ updatedAt: new Date() }).where(eq(bookmarks.id, bookmarkId)).run();
    }
    return changed;
  });
}
