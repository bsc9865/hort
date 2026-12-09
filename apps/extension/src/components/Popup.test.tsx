import { screen, waitFor, within } from '@testing-library/react';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { HortClient } from '../lib/client.js';
import { fakeFetch, sampleBookmark, type Call } from '../test/fake-api.js';
import { Popup, type PopupDeps } from './Popup.js';

const connection = { serverUrl: 'https://hort.example.org', token: 'hort_secret' };
const tab = { url: 'https://example.org/page', title: 'Example page' };
const dashboard = {
  tabs: [
    {
      id: 't1',
      name: 'Work',
      color: null,
      columns: 3,
      groups: [
        {
          id: 'g1',
          tabId: 't1',
          name: 'Tools',
          color: null,
          column: 1,
          sortMode: 'manual',
          items: [],
        },
      ],
    },
  ],
};

function setup({
  existing = null as ReturnType<typeof sampleBookmark> | null,
  connected = true,
  currentTab = tab,
  windowTabs = [] as { url: string; title: string }[],
  tabsGranted = true,
  pageHtml = undefined as (() => Promise<string | null>) | undefined,
} = {}) {
  const { fetchImpl, calls } = fakeFetch({
    'GET /bookmarks/lookup': () => ({ status: 200, body: { bookmark: existing } }),
    'GET /tags': () => ({
      status: 200,
      body: { items: [{ id: 'tag1', name: 'reading', color: null, count: 3 }] },
    }),
    'GET /collections': () => ({
      status: 200,
      body: {
        items: [
          { id: 'c1', parentId: null, name: 'Work', path: 'Work', color: null, bookmarkCount: 1 },
        ],
      },
    }),
    'GET /dashboard': () => ({ status: 200, body: dashboard }),
    'GET /bookmarks': () => ({
      status: 200,
      body: {
        items: [
          { id: 'b1', url: 'https://one.example/', title: 'One' },
          { id: 'b2', url: 'hort:note/b2', title: 'A note' },
          { id: 'b3', url: 'https://two.example/', title: 'Two' },
        ],
        total: 3,
      },
    }),
    'POST /bookmarks': (call: Call) => ({
      status: 201,
      body: sampleBookmark({ id: 'new', ...(call.body as object) }),
    }),
    'PATCH /bookmarks/b1': () => ({ status: 200, body: sampleBookmark() }),
    'POST /dashboard/items': () => ({ status: 201, body: {} }),
    'POST /bookmarks/new/archive/page': () => ({ status: 202, body: null }),
    'POST /bookmarks/lookup': () => ({
      status: 200,
      body: { matches: [{ url: 'https://example.org/known', bookmarkId: 'k1' }] },
    }),
    'POST /bookmarks/batch': (call: Call) => ({
      status: 201,
      body: {
        createdIds: (call.body as { items: unknown[] }).items.map((_, i) => `n${String(i)}`),
        skipped: 0,
        collectionId: 'c-new',
      },
    }),
  });
  const deps: PopupDeps = {
    loadConnection: () => Promise.resolve(connected ? connection : null),
    currentTab: () => Promise.resolve(currentTab),
    createClient: (c) => new HortClient(c, fetchImpl),
    openOptions: vi.fn(),
    openUrl: vi.fn(),
    close: vi.fn(),
    windowTabs: () => Promise.resolve(windowTabs),
    requestTabsPermission: vi.fn(() => Promise.resolve(tabsGranted)),
    openWindow: vi.fn(),
    ...(pageHtml ? { pageHtml } : {}),
  };
  render(<Popup deps={deps} />);
  return { deps, calls };
}

describe('Popup', () => {
  it('saves the current page with tags, note, collection and cockpit group', async () => {
    const { calls, deps } = setup();
    const title = await screen.findByLabelText('Title');
    expect(title).toHaveValue('Example page');
    await userEvent.clear(title);
    await userEvent.type(title, 'My page');
    const tags = screen.getByLabelText('Tags');
    await userEvent.type(tags, 'reading{Enter}later,');
    expect(
      within(screen.getByRole('list', { name: 'Selected tags' })).getAllByRole('listitem'),
    ).toHaveLength(2);
    await userEvent.type(screen.getByLabelText('Note'), 'Check *this*');
    await userEvent.click(screen.getByLabelText('Work'));
    await userEvent.selectOptions(screen.getByLabelText('Also add to the cockpit'), 'g1');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST' && c.path === '/bookmarks')?.body).toEqual({
      url: 'https://example.org/page',
      title: 'My page',
      note: 'Check *this*',
      tags: ['reading', 'later'],
      collectionIds: ['c1'],
      status: 'active',
      source: 'extension',
    });
    expect(calls.find((c) => c.path === '/dashboard/items')?.body).toEqual({
      groupId: 'g1',
      bookmarkId: 'new',
    });
    await waitFor(() => {
      expect(deps.close).toHaveBeenCalled();
    });
  });

  it('can send the page as the browser shows it, for pages behind a login', async () => {
    const pageHtml = vi.fn(() =>
      Promise.resolve('<!doctype html><html><body>Members only</body></html>'),
    );
    const { calls } = setup({ pageHtml });
    await userEvent.click(await screen.findByLabelText(/^Archive the page as I see it/));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(pageHtml).toHaveBeenCalled();
    expect(calls.find((c) => c.path === '/bookmarks/new/archive/page')?.body).toEqual({
      html: '<!doctype html><html><body>Members only</body></html>',
    });
  });

  it('offers no page copy where the browser cannot read the page', async () => {
    setup();
    await screen.findByLabelText('Title');
    expect(screen.queryByLabelText(/^Archive the page as I see it/)).not.toBeInTheDocument();
  });

  it('saves with Ctrl+Enter, also from the tag field', async () => {
    const { calls } = setup();
    await userEvent.type(await screen.findByLabelText('Tags'), '{Control>}{Enter}{/Control}');
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/bookmarks')).toBe(true);
  });

  it('updates a bookmark that is already saved', async () => {
    const existing = sampleBookmark({
      tags: ['old'],
      note: 'kept',
      status: 'catalog',
      collections: [{ id: 'c1', path: 'Work' }],
    });
    const { calls } = setup({ existing });
    expect(await screen.findByText(/Already saved on/)).toBeInTheDocument();
    expect(screen.getByLabelText('Note')).toHaveValue('kept');
    expect(screen.getByLabelText('Catalog')).toBeChecked();
    expect(screen.getByLabelText('Work')).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Update' }));
    expect(await screen.findByText('Updated.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({
      tags: ['old'],
      note: 'kept',
      status: 'catalog',
      collectionIds: ['c1'],
    });
    expect(calls.some((c) => c.method === 'POST' && c.path === '/bookmarks')).toBe(false);
  });

  it('asks to connect first', async () => {
    const { deps } = setup({ connected: false });
    expect(await screen.findByText(/Connect the extension/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open settings' }));
    expect(deps.openOptions).toHaveBeenCalled();
  });

  it('refuses pages that are not web addresses', async () => {
    setup({ currentTab: { url: 'chrome://extensions', title: 'Extensions' } });
    expect(await screen.findByText(/can’t be saved/)).toBeInTheDocument();
  });

  it('saves all tabs of the window into a new collection, skipping saved ones', async () => {
    const { calls, deps } = setup({
      windowTabs: [
        { url: 'https://example.org/one', title: 'One' },
        { url: 'chrome://settings', title: 'Settings' },
        { url: 'https://example.org/known', title: 'Known' },
        { url: 'https://example.org/one', title: 'One again' },
        { url: 'https://example.org/two', title: 'Two' },
      ],
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Save all tabs of this window' }),
    );
    expect(deps.requestTabsPermission).toHaveBeenCalled();
    const list = await screen.findByRole('list', { name: 'Tabs to save' });
    expect(within(list).getAllByRole('checkbox')).toHaveLength(3);
    expect(within(list).getByRole('checkbox', { name: /Known/ })).not.toBeChecked();
    expect(screen.getByLabelText<HTMLInputElement>('Name of the new collection').value).toMatch(
      /^Tabs of /,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save 2 tabs' }));
    expect(await screen.findByText('2 tabs saved.')).toBeInTheDocument();
    const batch = calls.find((call) => call.path === '/bookmarks/batch');
    expect(batch?.body).toMatchObject({
      items: [
        { url: 'https://example.org/one', title: 'One' },
        { url: 'https://example.org/two', title: 'Two' },
      ],
      source: 'extension',
    });
    expect((batch?.body as { newCollectionName: string }).newCollectionName).toMatch(/^Tabs of /);
    // The confirmation stays a moment longer than for a single page.
    await waitFor(
      () => {
        expect(deps.close).toHaveBeenCalled();
      },
      { timeout: 3000 },
    );
  });

  it('explains when access to the tabs is refused', async () => {
    setup({ tabsGranted: false });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Save all tabs of this window' }),
    );
    expect(await screen.findByText(/Without access to your tabs/)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Tabs to save' })).not.toBeInTheDocument();
  });

  it('opens a collection as tabs of a new window (web links only)', async () => {
    const { deps, calls } = setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Open a collection as tabs' }));
    expect(await screen.findByLabelText('Collection')).toHaveValue('c1');
    await userEvent.click(screen.getByRole('button', { name: 'Open in a new window' }));
    await waitFor(() => {
      expect(deps.openWindow).toHaveBeenCalledWith([
        'https://one.example/',
        'https://two.example/',
      ]);
    });
    expect(calls.some((call) => call.path.startsWith('/bookmarks?collectionId=c1'))).toBe(true);
    expect(deps.close).toHaveBeenCalled();
  });
});
