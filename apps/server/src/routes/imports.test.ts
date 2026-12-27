import {
  IMPORT_MAX_BYTES,
  bookmarkListResponseSchema,
  bookmarkSchema,
  importResultSchema,
} from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { SAMPLE_EXPORT } from '../test/bookmark-files.js';
import { ORIGIN, createClient, createTestApp, expectApiError } from '../test/harness.js';

async function signedIn() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'a@b.de', password: 'correct horse' });
  const cookie = [...client.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  const upload = (
    content: string | Uint8Array<ArrayBuffer>,
    fields: Record<string, string> = {},
  ) => {
    const form = new FormData();
    form.set('file', new File([content], 'bookmarks.html', { type: 'text/html' }));
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    return ctx.app.request(`${ORIGIN}/api/imports`, {
      method: 'POST',
      headers: { cookie, origin: ORIGIN },
      body: form,
    });
  };
  return { ...ctx, client, upload };
}

describe('POST /api/imports', () => {
  it('imports a bookmarks file and shows tags and collections in the list', async () => {
    const { client, upload } = await signedIn();
    const res = await upload(SAMPLE_EXPORT);
    expect(res.status).toBe(200);
    expect(importResultSchema.parse(await res.json())).toMatchObject({
      format: 'netscape',
      created: 3,
      merged: 1,
      invalidSkipped: 1,
    });

    const list = bookmarkListResponseSchema.parse(
      await (await client.get('/api/bookmarks')).json(),
    );
    const shared = list.items.find((b) => b.title === 'Shared');
    expect(shared).toMatchObject({
      tags: ['dev', 'shared'],
      collectionPaths: ['Private', 'Work / Tools'],
      source: 'import',
    });

    // The single-bookmark endpoint returns the same relations.
    const single = bookmarkSchema.parse(
      await (await client.get(`/api/bookmarks/${shared?.id ?? ''}`)).json(),
    );
    expect(single).toMatchObject({
      tags: ['dev', 'shared'],
      collectionPaths: ['Private', 'Work / Tools'],
    });
  });

  it('recognizes other services by content and keeps read state and favorites', async () => {
    const { client, upload } = await signedIn();
    const csv = [
      'URL,Title,Selection,Folder,Timestamp,Tags',
      'https://a.example/,Archived one,,Archive,1700000000,"[""longread""]"',
      'https://b.example/,Starred one,,Starred,1700000001,[]',
      'https://c.example/,In a folder,,Recipes,1700000002,[]',
    ].join('\n');
    const res = await upload(csv);
    expect(importResultSchema.parse(await res.json())).toMatchObject({
      format: 'instapaper',
      created: 3,
      collectionsCreated: 1,
      tagsCreated: 1,
    });
    const list = bookmarkListResponseSchema.parse(
      await (await client.get('/api/bookmarks')).json(),
    );
    const byTitle = (title: string) => list.items.find((b) => b.title === title);
    expect(byTitle('Archived one')).toMatchObject({
      readState: 'read',
      pinned: false,
      tags: ['longread'],
    });
    expect(byTitle('Starred one')).toMatchObject({ readState: 'unread', pinned: true });
    expect(byTitle('In a folder')?.collectionPaths).toEqual(['Recipes']);
    expect(byTitle('Archived one')?.createdAt).toBe(new Date(1_700_000_000_000).toISOString());
  });

  it('explains files of an unknown JSON shape', async () => {
    const { upload } = await signedIn();
    await expectApiError(await upload('{"hello":"world"}'), 422, 'INVALID_IMPORT_FILE');
  });

  it("imports Hort's own CSV export again", async () => {
    const source = await signedIn();
    const first = importResultSchema.parse(await (await source.upload(SAMPLE_EXPORT)).json());
    const csv = await (await source.client.get('/api/export?format=csv')).text();
    const target = await signedIn();
    const res = await target.upload(csv);
    expect(res.status).toBe(200);
    const again = importResultSchema.parse(await res.json());
    expect(again.format).toBe('csv');
    expect(again.created).toBe(first.created);
    // A CSV has a row per bookmark: the one empty collection of the sample cannot travel along.
    expect(again.collectionsCreated).toBe(first.collectionsCreated - 1);
  });

  it('names why a file could not be imported', async () => {
    const { upload } = await signedIn();
    const reason = async (content: string) =>
      (await expectApiError(await upload(content), 422, 'INVALID_IMPORT_FILE')).error.issues;
    expect(await reason('{"hello":"world"}')).toEqual([{ path: ['file'], code: 'unknown_json' }]);
    expect(await reason('{"broken": ')).toEqual([{ path: ['file'], code: 'invalid_json' }]);
    expect(await reason('{"format":"hort-export","version":99}')).toEqual([
      { path: ['file'], code: 'hort_version' },
    ]);
    expect(await reason('just some text')).toEqual([{ path: ['file'], code: 'not_bookmarks' }]);
  });

  it('honors skipDuplicates=false', async () => {
    const { upload } = await signedIn();
    await upload(SAMPLE_EXPORT);
    const res = await upload(SAMPLE_EXPORT, { skipDuplicates: 'false' });
    expect(importResultSchema.parse(await res.json()).created).toBe(3);
  });

  it('requires a session', async () => {
    const { app } = createTestApp();
    const form = new FormData();
    form.set('file', new File([SAMPLE_EXPORT], 'b.html'));
    await expectApiError(
      await app.request(`${ORIGIN}/api/imports`, { method: 'POST', body: form }),
      401,
      'UNAUTHORIZED',
    );
  });

  it('rejects requests without a file', async () => {
    const { app, client } = await signedIn();
    const cookie = [...client.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const form = new FormData();
    form.set('skipDuplicates', 'true');
    const res = await app.request(`${ORIGIN}/api/imports`, {
      method: 'POST',
      headers: { cookie },
      body: form,
    });
    await expectApiError(res, 400, 'VALIDATION_FAILED');
  });

  it('rejects files that are not bookmark exports', async () => {
    const { upload } = await signedIn();
    await expectApiError(
      await upload('<html><body>Hello</body></html>'),
      422,
      'INVALID_IMPORT_FILE',
    );
  });

  it('rejects files over the size limit', async () => {
    const { upload } = await signedIn();
    const res = await upload(new Uint8Array(IMPORT_MAX_BYTES + 100 * 1024));
    await expectApiError(res, 413, 'FILE_TOO_LARGE');
  });
});
