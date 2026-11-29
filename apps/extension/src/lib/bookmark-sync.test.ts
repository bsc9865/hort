import { describe, expect, it } from 'vitest';
import { planSync } from './bookmark-sync.js';

const b = (id: string, url: string, title = id) => ({ id, url, title });
const h = (id: string, url: string, collectionIds = ['c1']) => ({
  id,
  url,
  title: id,
  collectionIds,
});

describe('planSync', () => {
  it('copies new items both ways on the first sync', () => {
    const plan = planSync(
      [
        b('b1', 'https://a.example/'),
        b('b2', 'https://both.example/'),
        b('b3', 'javascript:void 0'),
      ],
      [h('h1', 'https://BOTH.example'), h('h2', 'https://hort.example/')],
      [],
    );
    expect(plan.toHort).toEqual([{ url: 'https://a.example/', title: 'b1' }]);
    expect(plan.toBrowser).toEqual([{ url: 'https://hort.example/', title: 'h2' }]);
    expect(plan.leaveCollection).toEqual([]);
    expect(plan.removeFromBrowser).toEqual([]);
    expect(plan.known.sort()).toEqual([
      'https://a.example/',
      'https://both.example/',
      'https://hort.example/',
    ]);
  });

  it('mirrors deletions of known items', () => {
    const known = ['https://a.example/', 'https://b.example/', 'https://c.example/'];
    const plan = planSync(
      [b('b1', 'https://a.example/'), b('b3', 'https://c.example/')],
      [h('h1', 'https://a.example/'), h('h2', 'https://b.example/')],
      known,
    );
    // b.example was deleted in the browser, c.example left the collection in Hort.
    expect(plan.leaveCollection.map((item) => item.id)).toEqual(['h2']);
    expect(plan.removeFromBrowser).toEqual(['b3']);
    expect(plan.known).toEqual(['https://a.example/']);
  });
});

describe('runSync', () => {
  it('applies the plan on both sides and remembers what is synced', async () => {
    const { runSync } = await import('./bookmark-sync.js');
    const browserItems = [
      b('b1', 'https://new-in-browser.example/'),
      b('b2', 'https://saved-elsewhere.example/'),
    ];
    const created: { url: string; title: string }[] = [];
    const calls: string[] = [];
    const next = await runSync(
      {
        collectionItems: () =>
          Promise.resolve([
            h('h1', 'https://new-in-hort.example/'),
            h('h2', 'https://gone.example/', ['c1', 'c2']),
          ]),
        lookupMany: (urls) =>
          Promise.resolve(
            new Map(urls.filter((u) => u.includes('elsewhere')).map((u) => [u, 'h9'])),
          ),
        createBatch: (body) => {
          calls.push(`batch:${body.items.map((i) => i.url).join()}`);
          return Promise.resolve({});
        },
        addToCollection: (ids, id) => {
          calls.push(`add:${ids.join()}->${id}`);
          return Promise.resolve();
        },
        setCollections: (id, ids) => {
          calls.push(`set:${id}=${ids.join()}`);
          return Promise.resolve();
        },
      },
      {
        children: () => Promise.resolve(browserItems),
        create: (_folder, item) => {
          created.push(item);
          return Promise.resolve();
        },
        remove: (id) => {
          calls.push(`remove:${id}`);
          return Promise.resolve();
        },
      },
      {
        collectionId: 'c1',
        collectionName: 'Reading',
        folderId: 'f1',
        known: ['https://gone.example/'],
        lastSyncAt: null,
        lastResult: null,
      },
      new Date('2026-01-01T00:00:00Z'),
    );
    expect(calls).toEqual(['add:h9->c1', 'batch:https://new-in-browser.example/', 'set:h2=c2']);
    expect(created).toEqual([{ url: 'https://new-in-hort.example/', title: 'h1' }]);
    expect(next.lastResult).toEqual({ toHort: 2, toBrowser: 1, removed: 1 });
    expect(next.known).toHaveLength(3);
  });
});
