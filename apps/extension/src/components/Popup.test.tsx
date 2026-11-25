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
    'POST /bookmarks': (call: Call) => ({
      status: 201,
      body: sampleBookmark({ id: 'new', ...(call.body as object) }),
    }),
    'PATCH /bookmarks/b1': () => ({ status: 200, body: sampleBookmark() }),
    'POST /dashboard/items': () => ({ status: 201, body: {} }),
  });
  const deps: PopupDeps = {
    loadConnection: () => Promise.resolve(connected ? connection : null),
    currentTab: () => Promise.resolve(currentTab),
    createClient: (c) => new HortClient(c, fetchImpl),
    openOptions: vi.fn(),
    openUrl: vi.fn(),
    close: vi.fn(),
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
});
