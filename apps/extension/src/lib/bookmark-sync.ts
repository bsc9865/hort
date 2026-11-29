import { normalizeUrl } from '@hort/shared';
import { z } from 'zod';

/**
 * Two-way sync of one browser bookmarks folder with one Hort collection (ADR 0070). `known`
 * holds the addresses present on both sides after the last sync, so a missing address can be
 * told apart: deleted on one side, or new on the other.
 */
export const syncConfigSchema = z.object({
  collectionId: z.string(),
  collectionName: z.string(),
  folderId: z.string(),
  known: z.array(z.string()),
  lastSyncAt: z.string().nullable(),
  lastResult: z
    .object({ toHort: z.number(), toBrowser: z.number(), removed: z.number() })
    .nullable(),
});
export type SyncConfig = z.infer<typeof syncConfigSchema>;

export interface BrowserItem {
  id: string;
  url: string;
  title: string;
}

export interface HortItem {
  id: string;
  url: string;
  title: string;
  collectionIds: string[];
}

export interface SyncPlan {
  /** New in the browser: save into the collection. */
  toHort: { url: string; title: string }[];
  /** Deleted in the browser: leave the collection (the bookmark stays in the library). */
  leaveCollection: HortItem[];
  /** New in the collection: add to the browser folder. */
  toBrowser: { url: string; title: string }[];
  /** Left the collection in Hort: remove from the browser folder. */
  removeFromBrowser: string[];
  /** Addresses on both sides afterwards. */
  known: string[];
}

const key = (url: string) => {
  try {
    return normalizeUrl(url);
  } catch {
    // Not a web address: compared as written.
    return url;
  }
};

export function planSync(browser: BrowserItem[], hort: HortItem[], knownList: string[]): SyncPlan {
  const known = new Set(knownList);
  const web = (url: string) => /^https?:\/\//i.test(url);
  const inBrowser = new Map(browser.filter((b) => web(b.url)).map((b) => [key(b.url), b]));
  const inHort = new Map(hort.filter((h) => web(h.url)).map((h) => [key(h.url), h]));
  const plan: SyncPlan = {
    toHort: [],
    leaveCollection: [],
    toBrowser: [],
    removeFromBrowser: [],
    known: [],
  };
  for (const [k, item] of inBrowser) {
    if (inHort.has(k)) {
      plan.known.push(k);
    } else if (known.has(k)) {
      plan.removeFromBrowser.push(item.id);
    } else {
      plan.toHort.push({ url: item.url, title: item.title });
      plan.known.push(k);
    }
  }
  for (const [k, item] of inHort) {
    if (inBrowser.has(k)) continue;
    if (known.has(k)) {
      plan.leaveCollection.push(item);
    } else {
      plan.toBrowser.push({ url: item.url, title: item.title });
      plan.known.push(k);
    }
  }
  return plan;
}

/** The browser's bookmarks API, as far as the sync needs it (a fake in tests). */
export interface BookmarksApi {
  /** Web bookmarks directly in the folder (sub-folders are left alone). */
  children(folderId: string): Promise<BrowserItem[]>;
  create(folderId: string, item: { url: string; title: string }): Promise<void>;
  remove(id: string): Promise<void>;
}

/** The part of the Hort client the sync uses. */
export interface SyncClient {
  collectionItems(collectionId: string): Promise<HortItem[]>;
  lookupMany(urls: string[]): Promise<Map<string, string>>;
  createBatch(body: {
    items: { url: string; title?: string }[];
    collectionIds: string[];
    source: 'extension';
    skipDuplicates: boolean;
  }): Promise<unknown>;
  addToCollection(ids: string[], collectionId: string): Promise<void>;
  setCollections(id: string, collectionIds: string[]): Promise<void>;
}

/** Runs one sync and returns the updated configuration. */
export async function runSync(
  client: SyncClient,
  api: BookmarksApi,
  config: SyncConfig,
  now = new Date(),
): Promise<SyncConfig> {
  const [browser, hort] = await Promise.all([
    api.children(config.folderId),
    client.collectionItems(config.collectionId),
  ]);
  const plan = planSync(browser, hort, config.known);

  if (plan.toHort.length > 0) {
    // Addresses saved elsewhere in Hort join the collection; the rest is created in it.
    const saved = await client.lookupMany(plan.toHort.map((item) => item.url));
    await client.addToCollection([...new Set(saved.values())], config.collectionId);
    const fresh = plan.toHort.filter((item) => !saved.has(item.url));
    for (let i = 0; i < fresh.length; i += 100) {
      await client.createBatch({
        items: fresh.slice(i, i + 100).map((item) => ({ url: item.url, title: item.title })),
        collectionIds: [config.collectionId],
        source: 'extension',
        skipDuplicates: false,
      });
    }
  }
  for (const item of plan.leaveCollection) {
    await client.setCollections(
      item.id,
      item.collectionIds.filter((id) => id !== config.collectionId),
    );
  }
  for (const item of plan.toBrowser) await api.create(config.folderId, item);
  for (const id of plan.removeFromBrowser) await api.remove(id);

  return {
    ...config,
    known: plan.known,
    lastSyncAt: now.toISOString(),
    lastResult: {
      toHort: plan.toHort.length,
      toBrowser: plan.toBrowser.length,
      removed: plan.leaveCollection.length + plan.removeFromBrowser.length,
    },
  };
}

/** Turns a browser bookmark tree node list into sync items (web bookmarks only). */
export function webChildren(nodes: { id: string; url?: string; title: string }[]): BrowserItem[] {
  return nodes.flatMap((node) =>
    node.url && /^https?:\/\//i.test(node.url)
      ? [{ id: node.id, url: node.url, title: node.title }]
      : [],
  );
}
