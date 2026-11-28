import {
  embed,
  embeddingText,
  fromBlob,
  normalize,
  textHash,
  toBlob,
  VectorMatrix,
  type PostJson,
  type ProviderConfig,
} from '@hort/ai';
import { and, bookmarks, embeddings, eq, inArray, snapshots, sql, type Db } from '@hort/db';
import { loadRelations } from '../bookmarks/relations.js';

/** Bookmarks embedded per provider request. */
const BATCH = 32;

/**
 * Per-user vector matrices in memory (ADR 0047), rebuilt from the `embeddings` table after the
 * index changed. 10,000 bookmarks × 768 dimensions take about 30 MB.
 */
export class VectorCache {
  private readonly matrices = new Map<string, { model: string; matrix: VectorMatrix }>();
  /** Embeddings of recent search queries, so typing does not ask the model twice. */
  private readonly queries = new Map<string, Float32Array>();

  invalidate(userId: string): void {
    this.matrices.delete(userId);
  }

  matrix(db: Db, userId: string, model: string): VectorMatrix {
    const cached = this.matrices.get(userId);
    if (cached?.model === model) return cached.matrix;
    const rows = db
      .select({ id: embeddings.bookmarkId, vector: embeddings.vector, d: embeddings.dimensions })
      .from(embeddings)
      .where(and(eq(embeddings.userId, userId), eq(embeddings.model, model)))
      .all();
    const dimensions = rows[0]?.d ?? 0;
    const matrix = new VectorMatrix(
      rows.map((row) => ({ id: row.id, vector: fromBlob(row.vector) })),
      dimensions,
    );
    this.matrices.set(userId, { model, matrix });
    return matrix;
  }

  async queryVector(provider: ProviderConfig, post: PostJson, text: string): Promise<Float32Array> {
    const key = `${provider.embeddingModel}\0${text}`;
    const cached = this.queries.get(key);
    if (cached) return cached;
    const [vector] = await embed(provider, post, [text]);
    const normalized = normalize(vector ?? []);
    this.queries.set(key, normalized);
    // Small LRU: drop the oldest entries.
    while (this.queries.size > 200) {
      const oldest = this.queries.keys().next().value;
      if (oldest === undefined) break;
      this.queries.delete(oldest);
    }
    return normalized;
  }
}

/**
 * Bookmarks of the user whose embedding is missing, of another model, or possibly outdated
 * (bookmark or reader text changed since). Trash is left out.
 */
function candidates(db: Db, userId: string, model: string, limit: number): string[] {
  return (
    db.$client
      .prepare(
        `SELECT b.id AS id FROM bookmarks b
         LEFT JOIN embeddings e ON e.bookmark_id = b.id
         WHERE b.user_id = ? AND b.status <> 'trashed' AND (
           e.bookmark_id IS NULL OR e.model <> ? OR b.updated_at > e.updated_at OR
           EXISTS (SELECT 1 FROM snapshots s WHERE s.bookmark_id = b.id AND s.kind = 'readable'
                   AND s.created_at > e.updated_at))
         ORDER BY b.id DESC LIMIT ?`,
      )
      .all(userId, model, limit) as { id: string }[]
  ).map((row) => row.id);
}

export function indexCounts(db: Db, userId: string, model: string | null) {
  const total =
    db
      .select({ n: sql<number>`count(*)` })
      .from(bookmarks)
      .where(and(eq(bookmarks.userId, userId), sql`${bookmarks.status} <> 'trashed'`))
      .get()?.n ?? 0;
  if (!model) return { embedded: 0, total };
  const pending = candidates(db, userId, model, 1_000_000).length;
  return { embedded: total - pending, total };
}

/**
 * Embeds up to one batch of the user's outdated bookmarks; returns how many were handled (0 when
 * the index is complete). Unchanged texts only get a new timestamp, without asking the model.
 */
export async function indexBatch(
  db: Db,
  userId: string,
  provider: ProviderConfig,
  post: PostJson,
  cache: VectorCache,
): Promise<number> {
  const model = provider.embeddingModel;
  const ids = candidates(db, userId, model, BATCH);
  if (ids.length === 0) return 0;
  const rows = db.select().from(bookmarks).where(inArray(bookmarks.id, ids)).all();
  const relations = loadRelations(db, userId, ids);
  const readable = new Map(
    db
      .select({ id: snapshots.bookmarkId, text: snapshots.text })
      .from(snapshots)
      .where(and(inArray(snapshots.bookmarkId, ids), eq(snapshots.kind, 'readable')))
      .all()
      .map((row) => [row.id, row.text]),
  );
  const existing = new Map(
    db
      .select({ id: embeddings.bookmarkId, hash: embeddings.textHash })
      .from(embeddings)
      .where(inArray(embeddings.bookmarkId, ids))
      .all()
      .map((row) => [row.id, row.hash]),
  );
  const items = rows.map((row) => {
    const text = embeddingText({
      title: row.title,
      description: row.description,
      url: row.url,
      tags: relations.get(row.id)?.tags ?? [],
      note: row.note,
      // Uploaded PDFs (ADR 0067) have their extracted text instead of an archived page.
      content: readable.get(row.id) ?? row.fileText ?? null,
    });
    return { id: row.id, text, hash: textHash(model, text) };
  });
  const changed = items.filter((item) => existing.get(item.id) !== item.hash);
  const vectors = await embed(
    provider,
    post,
    changed.map((item) => item.text || ' '),
  );
  const now = new Date();
  db.transaction((tx) => {
    for (const item of items) {
      const index = changed.indexOf(item);
      if (index === -1) {
        tx.update(embeddings)
          .set({ updatedAt: now })
          .where(eq(embeddings.bookmarkId, item.id))
          .run();
        continue;
      }
      const vector = normalize(vectors[index] ?? []);
      const values = {
        model,
        dimensions: vector.length,
        vector: toBlob(vector),
        textHash: item.hash,
        updatedAt: now,
      };
      tx.insert(embeddings)
        .values({ bookmarkId: item.id, userId, ...values })
        .onConflictDoUpdate({ target: embeddings.bookmarkId, set: values })
        .run();
    }
  });
  if (changed.length > 0) cache.invalidate(userId);
  return items.length;
}
