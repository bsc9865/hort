import { bookmarks, eq } from '@hort/db';
import { bookmarkSchema, exportV1Schema } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { PNG_1X1 } from '../test/images.js';
import { textEpub } from '../test/epub.js';
import { textPdf } from '../test/pdf.js';
import { ORIGIN, createClient, createTestApp, expectApiError } from '../test/harness.js';

async function setup(env: Record<string, string> = {}) {
  const ctx = createTestApp(env);
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const cookie = () => [...client.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  const upload = (data: Buffer | string, name: string, fields: Record<string, string> = {}) => {
    const form = new FormData();
    form.set('file', new File([data], name, { type: 'application/x-anything' }));
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    return ctx.app.request(`${ORIGIN}/api/uploads`, {
      method: 'POST',
      headers: { cookie: cookie(), origin: ORIGIN },
      body: form,
    });
  };
  return { ...ctx, client, upload };
}

describe('notes and uploads', () => {
  it('saves notes without a web address and keeps background jobs away from them', async () => {
    const { client, services, db } = await setup();
    const res = await client.post('/api/notes', {
      title: 'Meeting ideas',
      note: '- first\n- second',
      tags: ['ideas'],
    });
    expect(res.status).toBe(201);
    const note = bookmarkSchema.parse(await res.json());
    expect(note).toMatchObject({ type: 'note', url: `hort:note/${note.id}`, tags: ['ideas'] });
    while ((await services.worker.runDue()) > 0);
    expect(db.select().from(bookmarks).where(eq(bookmarks.id, note.id)).get()?.metadataState).toBe(
      'done',
    );
    // Searchable like any bookmark, but it has no address to change or archive.
    const found = (await (await client.get('/api/bookmarks?q=second')).json()) as {
      items: { id: string }[];
    };
    expect(found.items.map((b) => b.id)).toEqual([note.id]);
    await expectApiError(
      await client.patch(`/api/bookmarks/${note.id}`, { url: 'https://x.example/' }),
      400,
      'VALIDATION_FAILED',
    );
    const watched = bookmarkSchema.parse(
      await (await client.patch(`/api/bookmarks/${note.id}`, { watchChanges: true })).json(),
    );
    expect(watched.watch).toBeNull();
  });

  it('uploads images, PDFs and other files and serves them to the owner only', async () => {
    const { client, upload, app, db, services } = await setup();
    const image = bookmarkSchema.parse(
      await (await upload(PNG_1X1, 'pixel.png', { tags: 'scan, receipt' })).json(),
    );
    expect(image).toMatchObject({
      type: 'image',
      title: 'pixel.png',
      tags: ['receipt', 'scan'],
      file: { name: 'pixel.png', mimeType: 'image/png', size: PNG_1X1.length },
    });
    expect(image.previewImageUrl).not.toBeNull();
    const pdf = bookmarkSchema.parse(
      await (await upload('%PDF-1.4 tiny', '../../etc/report.pdf', { title: 'Report' })).json(),
    );
    expect(pdf).toMatchObject({ type: 'pdf', title: 'Report', file: { name: 'report.pdf' } });
    const html = bookmarkSchema.parse(
      await (await upload('<script>alert(1)</script>', 'page.html')).json(),
    );
    expect(html.type).toBe('file');

    const shown = await client.get(image.file?.url ?? '');
    expect(shown.headers.get('content-type')).toBe('image/png');
    expect(shown.headers.get('content-disposition')).toMatch(/^inline;/);
    expect(Buffer.from(await shown.arrayBuffer()).equals(PNG_1X1)).toBe(true);
    // Anything not known to be harmless is a download, never rendered.
    const download = await client.get(html.file?.url ?? '');
    expect(download.headers.get('content-type')).toBe('application/octet-stream');
    expect(download.headers.get('content-disposition')).toMatch(/^attachment;/);
    expect(download.headers.get('content-security-policy')).toContain('sandbox');
    expect(
      (await client.get(`${pdf.file?.url ?? ''}?download`)).headers.get('content-disposition'),
    ).toMatch(/^attachment; filename="report.pdf"/);

    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    await expectApiError(await bob.get(image.file?.url ?? ''), 404, 'NOT_FOUND');

    // The export describes the file; deleting the bookmark for good frees it (after an hour).
    const data = exportV1Schema.parse(await (await client.get('/api/export')).json());
    expect(data.bookmarks.find((b) => b.id === pdf.id)?.file).toMatchObject({
      name: 'report.pdf',
      mimeType: 'application/pdf',
    });
    expect(services.uploads.list()).toHaveLength(3);
    expect(services.uploads.sweep(db)).toBe(0);
  });

  it('stores the main color of images and finds them by it (ADR 0072)', async () => {
    const { client, upload } = await setup();
    const image = bookmarkSchema.parse(await (await upload(PNG_1X1, 'sky.png')).json());
    expect(image.file?.color).toBeNull();
    const pdf = bookmarkSchema.parse(await (await upload('%PDF-1.4 tiny', 'a.pdf')).json());

    const colored = bookmarkSchema.parse(
      await (await client.put(`/api/bookmarks/${image.id}/color`, { color: '#2563EB' })).json(),
    );
    expect(colored.file?.color).toBe('#2563eb');
    await expectApiError(
      await client.put(`/api/bookmarks/${pdf.id}/color`, { color: '#2563eb' }),
      400,
      'VALIDATION_FAILED',
    );
    await expectApiError(
      await client.put(`/api/bookmarks/${image.id}/color`, { color: 'blue' }),
      400,
      'VALIDATION_FAILED',
    );

    const titles = async (q: string) =>
      (
        (await (await client.get(`/api/bookmarks?q=${encodeURIComponent(q)}`)).json()) as {
          items: { title: string }[];
        }
      ).items.map((b) => b.title);
    expect(await titles('color:blue')).toEqual(['sky.png']);
    expect(await titles('farbe:blau')).toEqual(['sky.png']);
    expect(await titles('color:red')).toEqual([]);
    expect(await titles('-color:blue')).toEqual(['a.pdf']);
  });

  it('rejects files over the limit and empty ones', async () => {
    const { upload } = await setup({ UPLOAD_MAX_MB: '1' });
    await expectApiError(
      await upload(Buffer.alloc(1024 * 1024 + 1, 1), 'big.bin'),
      413,
      'FILE_TOO_LARGE',
    );
    await expectApiError(await upload('', 'empty.txt'), 400, 'VALIDATION_FAILED');
  });
});

describe('search inside uploaded PDFs', () => {
  it('extracts the text in the background and finds the PDF by it', async () => {
    const { client, upload, services } = await setup();
    const pdf = bookmarkSchema.parse(
      await (await upload(textPdf('Notes on quantum gardening'), 'notes.pdf')).json(),
    );
    expect(pdf.type).toBe('pdf');
    const search = async (q: string) =>
      (
        (await (await client.get(`/api/bookmarks?q=${encodeURIComponent(q)}`)).json()) as {
          items: { id: string }[];
        }
      ).items.map((b) => b.id);
    expect(await search('gardening')).toEqual([]);
    while ((await services.worker.runDue()) > 0);
    expect(await search('quantum gardening')).toEqual([pdf.id]);
    expect(await search('gardening archive:only')).toEqual([pdf.id]);
  });

  it('finds an uploaded e-book by its text, in reading order', async () => {
    const { client, upload, services, db } = await setup();
    const book = bookmarkSchema.parse(
      await (
        await upload(
          textEpub(['Chapter about quokka islands', 'Preface &amp; thanks']),
          'novel.epub',
        )
      ).json(),
    );
    expect(book).toMatchObject({ type: 'file', file: { name: 'novel.epub' } });
    while ((await services.worker.runDue()) > 0);
    const found = (await (
      await client.get(`/api/bookmarks?q=${encodeURIComponent('quokka islands')}`)
    ).json()) as { items: { id: string }[] };
    expect(found.items.map((b) => b.id)).toEqual([book.id]);
    // The spine lists the second chapter first; markup and styles are gone.
    expect(db.select().from(bookmarks).where(eq(bookmarks.id, book.id)).get()?.fileText).toBe(
      'Preface & thanks Chapter about quokka islands',
    );
  });

  it('leaves broken PDFs unsearchable without failing the upload', async () => {
    const { upload, services, db } = await setup();
    const res = await upload('%PDF-1.4 not really a pdf', 'broken.pdf');
    expect(res.status).toBe(201);
    const { id } = bookmarkSchema.parse(await res.json());
    while ((await services.worker.runDue()) > 0);
    // No text found (or the PDF could not be read): nothing to search, nothing broken.
    expect(db.select().from(bookmarks).where(eq(bookmarks.id, id)).get()?.fileText ?? '').toBe('');
  });
});
