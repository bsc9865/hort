import {
  askPrompt,
  chat,
  citedSources,
  cleanSummary,
  ORGANIZE_BATCH,
  organizePrompt,
  parseOrganizeAnswer,
  reciprocalRankFusion,
  summaryPrompt,
  type ChatMessage,
  type PostJson,
  type ProviderConfig,
} from '@hort/ai';
import {
  and,
  bookmarks,
  eq,
  inArray,
  ne,
  snapshots,
  summaries,
  type Db,
  type DbExecutor,
  type UserRow,
} from '@hort/db';
import { parseQuery } from '@hort/search';
import type { AskResponse, BookmarkSummary, OrganizeResponse } from '@hort/shared';
import { loadRelations } from '../bookmarks/relations.js';
import { listing } from '../routes/collections.js';
import { AppError } from '../errors.js';
import { matchingBookmarkIds } from '../search/execute.js';
import type { VectorCache } from './semantic.js';

/** Bookmarks shown to the model for one question. */
const ASK_SOURCES = 8;
const ASK_MIN_SCORE = 0.2;

function readableText(db: DbExecutor, bookmarkIds: string[]): Map<string, string> {
  if (bookmarkIds.length === 0) return new Map();
  return new Map(
    db
      .select({ id: snapshots.bookmarkId, text: snapshots.text })
      .from(snapshots)
      .where(and(inArray(snapshots.bookmarkId, bookmarkIds), eq(snapshots.kind, 'readable')))
      .all()
      .flatMap((row) => (row.text ? [[row.id, row.text] as const] : [])),
  );
}

export function loadSummaries(db: DbExecutor, bookmarkIds: string[]): Map<string, BookmarkSummary> {
  if (bookmarkIds.length === 0) return new Map();
  return new Map(
    db
      .select()
      .from(summaries)
      .where(inArray(summaries.bookmarkId, bookmarkIds))
      .all()
      .map((row) => [
        row.bookmarkId,
        { text: row.text, model: row.model, createdAt: row.createdAt.toISOString() },
      ]),
  );
}

/** Summarizes the archived reader text of one bookmark and stores it (ADR 0063). */
export async function summarizeBookmark(
  db: Db,
  user: UserRow,
  bookmarkId: string,
  provider: ProviderConfig,
  post: PostJson,
): Promise<BookmarkSummary> {
  const row = db
    .select()
    .from(bookmarks)
    .where(and(eq(bookmarks.id, bookmarkId), eq(bookmarks.userId, user.id)))
    .get();
  if (!row) throw new AppError('NOT_FOUND', 'Bookmark not found');
  const text = readableText(db, [row.id]).get(row.id);
  if (!text) throw new AppError('CONFLICT', 'The page has no archived text to summarize yet');
  const answer = cleanSummary(
    await chat(
      provider,
      post,
      summaryPrompt({ title: row.title, url: row.url, text }, user.locale),
    ),
  );
  if (answer === '') throw new AppError('AI_PROVIDER_FAILED', 'The model gave no summary');
  const values = { text: answer, model: provider.chatModel, createdAt: new Date() };
  db.insert(summaries)
    .values({ bookmarkId: row.id, ...values })
    .onConflictDoUpdate({ target: summaries.bookmarkId, set: values })
    .run();
  return { text: answer, model: values.model, createdAt: values.createdAt.toISOString() };
}

/** Words of a question worth searching for (3+ letters, at most 10). */
export function questionWords(question: string): string[] {
  return [...new Set(question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])].slice(0, 10);
}

/**
 * Bookmarks that may answer a question: by meaning (when the semantic index is usable) fused
 * with keyword matches ranked by how many of the question's words they contain.
 */
async function retrieve(
  deps: { db: Db; cache: VectorCache },
  user: UserRow,
  question: string,
  semantic: { provider: ProviderConfig; post: PostJson } | null,
): Promise<string[]> {
  const counts = new Map<string, number>();
  for (const word of questionWords(question)) {
    for (const id of matchingBookmarkIds(deps.db, user.id, parseQuery(word)).slice(0, 200)) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  const keyword = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, ASK_SOURCES * 2)
    .map(([id]) => id);
  const lists = [keyword];
  if (semantic) {
    const matrix = deps.cache.matrix(deps.db, user.id, semantic.provider.embeddingModel);
    if (matrix.size > 0) {
      try {
        const vector = await deps.cache.queryVector(semantic.provider, semantic.post, question);
        lists.unshift(
          matrix.nearest(vector, ASK_SOURCES * 2, { minScore: ASK_MIN_SCORE }).map((hit) => hit.id),
        );
      } catch {
        // The embedding model is unavailable: answer from the keyword matches.
      }
    }
  }
  return reciprocalRankFusion(lists).slice(0, ASK_SOURCES);
}

/** "Ask your library" (ADR 0063): an answer from the person's bookmarks, with citations. */
export async function askLibrary(
  deps: { db: Db; cache: VectorCache },
  user: UserRow,
  question: string,
  history: ChatMessage[],
  provider: ProviderConfig,
  post: PostJson,
  useSemantic: boolean,
): Promise<AskResponse> {
  const ids = await retrieve(deps, user, question, useSemantic ? { provider, post } : null);
  const rows = new Map(
    (ids.length > 0
      ? deps.db
          .select()
          .from(bookmarks)
          .where(
            and(
              inArray(bookmarks.id, ids),
              eq(bookmarks.userId, user.id),
              ne(bookmarks.status, 'trashed'),
            ),
          )
          .all()
      : []
    ).map((row) => [row.id, row]),
  );
  const ordered = ids.flatMap((id) => {
    const row = rows.get(id);
    return row ? [row] : [];
  });
  const texts = readableText(
    deps.db,
    ordered.map((row) => row.id),
  );
  const summaryOf = loadSummaries(
    deps.db,
    ordered.map((row) => row.id),
  );
  const sources = ordered.map((row) => ({
    title: row.title || row.url,
    url: row.url,
    text: [row.description, summaryOf.get(row.id)?.text ?? '', row.note, texts.get(row.id) ?? '']
      .filter((part) => part.trim() !== '')
      .join('\n'),
  }));
  const answer = (
    await chat(provider, post, askPrompt(question, sources, history, user.locale))
  ).trim();
  return {
    answer,
    sources: citedSources(answer, ordered.length).flatMap((n) => {
      const row = ordered[n - 1];
      return row ? [{ n, id: row.id, title: row.title || row.url, url: row.url }] : [];
    }),
  };
}

/** Bookmarks (not in the trash) that are in no collection, newest first. */
function unsortedIds(db: Db, userId: string): string[] {
  return (
    db.$client
      .prepare(
        `SELECT b.id AS id FROM bookmarks b
         WHERE b.user_id = ? AND b.status <> 'trashed'
           AND NOT EXISTS (SELECT 1 FROM bookmark_collections bc WHERE bc.bookmark_id = b.id)
         ORDER BY b.created_at DESC`,
      )
      .all(userId) as { id: string }[]
  ).map((row) => row.id);
}

/**
 * Proposals where bookmarks without a collection belong (ADR 0064). Smart lists are no
 * targets (they hold no bookmarks); nothing is changed here.
 */
export async function organizeProposals(
  db: Db,
  user: UserRow,
  provider: ProviderConfig,
  post: PostJson,
): Promise<OrganizeResponse> {
  const all = unsortedIds(db, user.id);
  const ids = all.slice(0, ORGANIZE_BATCH);
  const collections = listing(db, user.id).filter((c) => c.smartQuery === null);
  if (ids.length === 0) return { proposals: [], unsorted: 0 };
  const rows = new Map(
    db
      .select()
      .from(bookmarks)
      .where(inArray(bookmarks.id, ids))
      .all()
      .map((row) => [row.id, row]),
  );
  const ordered = ids.flatMap((id) => {
    const row = rows.get(id);
    return row ? [row] : [];
  });
  const relations = loadRelations(
    db,
    user.id,
    ordered.map((row) => row.id),
  );
  const site = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      // Notes and uploads have no site.
      return 'note';
    }
  };
  const paths = collections.map((c) => c.path);
  const answer = await chat(
    provider,
    post,
    organizePrompt(
      ordered.map((row) => ({
        title: row.title || row.url,
        site: site(row.url),
        tags: relations.get(row.id)?.tags ?? [],
      })),
      paths,
      user.locale,
    ),
    { json: true },
  );
  const byPath = new Map(collections.map((c) => [c.path, c.id]));
  return {
    proposals: parseOrganizeAnswer(answer, ordered.length, paths).flatMap(
      ({ index, target }): OrganizeResponse['proposals'] => {
        const row = ordered[index];
        if (!row) return [];
        const bookmark = { id: row.id, title: row.title || row.url, url: row.url };
        if (target.kind === 'new') return [{ bookmark, target }];
        const collectionId = byPath.get(target.path);
        return collectionId
          ? [{ bookmark, target: { kind: 'existing' as const, collectionId, path: target.path } }]
          : [];
      },
    ),
    unsorted: all.length,
  };
}
