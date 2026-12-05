import { reciprocalRankFusion } from '@hort/ai';
import type { Db } from '@hort/db';
import type { ParsedQuery } from '@hort/search';
import type { Config } from '../config.js';
import { matchingBookmarkIds, searchBookmarks, type SearchHit } from '../search/execute.js';
import type { VectorCache } from './semantic.js';
import { activeProvider, providerPost } from './settings.js';

/** Keyword matches that take part in the fusion; later ones follow in keyword order. */
const KEYWORD_POOL = 200;
/** Matches by meaning added to a search at most. */
const SEMANTIC_LIMIT = 20;
/** Similarity below which nothing counts as related; and how far below the best hit. */
const MIN_SCORE = 0.2;
const BEST_GAP = 0.1;
/** Waiting for the query embedding at most; the search then runs by keywords only. */
const QUERY_TIMEOUT_MS = 5000;

export interface AiSearchDeps {
  db: Db;
  config: Config;
  cache: VectorCache;
}

export interface HybridResult {
  /** The page, in order, with keyword highlights where there are any. */
  hits: { id: string; highlight: SearchHit['highlight'] }[];
  total: number;
  semanticIds: string[];
}

/**
 * Keyword search fused with meaning (reciprocal rank fusion, ADR 0047). Filters and excluded
 * words apply to both; null when semantic search cannot help (no words, empty index, provider
 * unreachable) – the caller then searches by keywords alone.
 */
export async function hybridSearch(
  deps: AiSearchDeps,
  userId: string,
  query: ParsedQuery,
  page: { limit: number; offset: number },
): Promise<HybridResult | null> {
  const { db, config, cache } = deps;
  const words = query.terms
    .filter((term) => !term.negated)
    .map((term) => term.value)
    .join(' ');
  const provider = activeProvider(db, config);
  if (!provider || words === '') return null;
  const matrix = cache.matrix(db, userId, provider.embeddingModel);
  if (matrix.size === 0) return null;
  let vector: Float32Array;
  try {
    vector = await cache.queryVector(provider, providerPost(QUERY_TIMEOUT_MS), words);
  } catch {
    // The model server is down or slow: keyword results are still useful.
    return null;
  }

  const keyword = searchBookmarks(db, userId, query, { limit: KEYWORD_POOL, offset: 0 });
  const allowed = new Set(
    matchingBookmarkIds(db, userId, {
      terms: query.terms.filter((term) => term.negated),
      filters: query.filters,
    }),
  );
  const near = matrix.nearest(vector, SEMANTIC_LIMIT, { allowed, minScore: MIN_SCORE });
  const best = near[0]?.score ?? 0;
  const semantic = near.filter((hit) => hit.score >= best - BEST_GAP).map((hit) => hit.id);
  const keywordIds = keyword.hits.map((hit) => hit.row.id);
  const inKeyword = new Set(keywordIds);
  const semanticIds = semantic.filter((id) => !inKeyword.has(id));
  const fused = reciprocalRankFusion([keywordIds, semantic]);

  const highlights = new Map(keyword.hits.map((hit) => [hit.row.id, hit.highlight]));
  const end = page.offset + page.limit;
  const ids = fused.slice(page.offset, end);
  // Beyond the fused part: the remaining keyword matches in their order.
  if (end > fused.length && keyword.total > KEYWORD_POOL) {
    const start = Math.max(page.offset, fused.length);
    const rest = searchBookmarks(db, userId, query, {
      limit: end - start,
      offset: KEYWORD_POOL + (start - fused.length),
    });
    for (const hit of rest.hits) {
      ids.push(hit.row.id);
      highlights.set(hit.row.id, hit.highlight);
    }
  }
  return {
    hits: ids.map((id) => ({ id, highlight: highlights.get(id) ?? null })),
    total: keyword.total + semanticIds.length,
    semanticIds,
  };
}

/** How many related bookmarks "find similar" offers at most. */
const SIMILAR_MAX = 100;

/** Bookmarks closest in meaning to one of the user's bookmarks (empty if it is not indexed). */
export function similarBookmarks(
  deps: AiSearchDeps,
  userId: string,
  bookmarkId: string,
  page: { limit: number; offset: number },
): { ids: string[]; total: number } {
  const provider = activeProvider(deps.db, deps.config);
  if (!provider) return { ids: [], total: 0 };
  const matrix = deps.cache.matrix(deps.db, userId, provider.embeddingModel);
  const vector = matrix.vectorOf(bookmarkId);
  if (!vector) return { ids: [], total: 0 };
  const allowed = new Set(matchingBookmarkIds(deps.db, userId, { terms: [], filters: [] }));
  const near = matrix.nearest(vector, SIMILAR_MAX, {
    allowed,
    exclude: bookmarkId,
    minScore: MIN_SCORE,
  });
  return {
    ids: near.slice(page.offset, page.offset + page.limit).map((hit) => hit.id),
    total: near.length,
  };
}

/**
 * Only what is close in meaning to the words (search mode "meaning", ADR 0089); filters and
 * excluded words apply. Null when semantic search cannot run (no index, provider unreachable).
 */
export async function meaningSearch(
  deps: AiSearchDeps,
  userId: string,
  query: ParsedQuery,
  page: { limit: number; offset: number },
): Promise<{ ids: string[]; total: number } | null> {
  const { db, config, cache } = deps;
  const words = query.terms
    .filter((term) => !term.negated)
    .map((term) => term.value)
    .join(' ');
  const provider = activeProvider(db, config);
  if (!provider || words === '') return null;
  const matrix = cache.matrix(db, userId, provider.embeddingModel);
  if (matrix.size === 0) return null;
  let vector: Float32Array;
  try {
    vector = await cache.queryVector(provider, providerPost(QUERY_TIMEOUT_MS), words);
  } catch {
    return null;
  }
  const allowed = new Set(
    matchingBookmarkIds(db, userId, {
      terms: query.terms.filter((term) => term.negated),
      filters: query.filters,
    }),
  );
  const near = matrix.nearest(vector, SIMILAR_MAX, { allowed, minScore: MIN_SCORE });
  return {
    ids: near.slice(page.offset, page.offset + page.limit).map((hit) => hit.id),
    total: near.length,
  };
}
