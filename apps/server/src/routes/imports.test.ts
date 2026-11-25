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
