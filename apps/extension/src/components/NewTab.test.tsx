import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Dashboard } from '@hort/shared';
import { describe, expect, it, vi } from 'vitest';
import { HortClient } from '../lib/client.js';
import { fakeFetch } from '../test/fake-api.js';
import { NewTab, type NewTabDeps } from './NewTab.js';

const connection = { serverUrl: 'https://hort.example.org', token: 'hort_secret' };

const link = (id: string, title: string, url: string, faviconUrl: string | null = null) => ({
  id,
  color: null,
  bookmark: { id: `b${id}`, url, title, faviconUrl },
});

const dashboard: Dashboard = {
  tabs: [
    {
      id: 't1',
      name: 'Daily',
      color: 'blue',
      columns: 2,
      groups: [
        {
          id: 'g1',
          tabId: 't1',
          name: 'News',
          color: null,
          column: 1,
          sortMode: 'alpha',
          items: [
            link('1', 'Zeitung', 'https://zeitung.example/', '/api/assets/icon1'),
            link('2', 'Café Blog', 'https://cafe.example/'),
          ],
        },
      ],
    },
    {
      id: 't2',
      name: 'Work',
      color: null,
      columns: 1,
      groups: [
        {
          id: 'g2',
          tabId: 't2',
          name: 'Tools',
          color: null,
          column: 1,
          sortMode: 'manual',
          items: [link('3', 'Café Tool', 'https://tool.example/')],
        },
      ],
    },
  ],
};

function setup({
  connected = true,
  online = true,
  cache = null as { dashboard: Dashboard; savedAt: string } | null,
} = {}) {
  const { fetchImpl } = fakeFetch({
    'GET /dashboard': () =>
      online
        ? { status: 200, body: dashboard }
        : { status: 503, body: { error: { code: 'INTERNAL', message: 'down' } } },
  });
  const deps: NewTabDeps = {
    loadConnection: () => Promise.resolve(connected ? connection : null),
    createClient: (c) => {
      const client = new HortClient(c, fetchImpl);
      client.assetDataUrl = vi.fn(() => Promise.resolve('data:image/png;base64,AAAA'));
      return client;
    },
    loadCache: () => Promise.resolve(cache ? { serverUrl: connection.serverUrl, ...cache } : null),
    saveCache: vi.fn(() => Promise.resolve()),
    loadFavicons: () => Promise.resolve({}),
    saveFavicons: vi.fn(() => Promise.resolve()),
    loadSelectedTab: () => Promise.resolve(null),
    saveSelectedTab: vi.fn(() => Promise.resolve()),
    openOptions: vi.fn(),
  };
  render(<NewTab deps={deps} />);
  return deps;
}

describe('NewTab', () => {
  it('shows the cockpit, sorted, with favicons, and caches it', async () => {
    const deps = setup();
    const news = await screen.findByRole('region', { name: 'News' });
    const links = within(news).getAllByRole('link');
    expect(links.map((a) => a.textContent)).toEqual(['cCafé Blog', 'Zeitung']); // letter placeholder + title
    expect(links[1]).toHaveAttribute('href', 'https://zeitung.example/');
    expect(links[1]).not.toHaveAttribute('target');
    await waitFor(() => {
      expect(news.querySelector('img')).toHaveAttribute('src', 'data:image/png;base64,AAAA');
    });
    expect(deps.saveCache).toHaveBeenCalledWith(connection.serverUrl, dashboard);
    await waitFor(() => {
      expect(deps.saveFavicons).toHaveBeenCalledWith({
        '/api/assets/icon1': 'data:image/png;base64,AAAA',
      });
    });
    expect(screen.getByRole('link', { name: 'Edit in Hort' })).toHaveAttribute(
      'href',
      'https://hort.example.org/?tab=t1',
    );
  });

  it('switches tabs with the arrow keys and remembers the choice', async () => {
    const deps = setup();
    const daily = await screen.findByRole('tab', { name: 'Daily' });
    daily.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Work' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Work' })).toHaveFocus();
    expect(deps.saveSelectedTab).toHaveBeenCalledWith('t2');
    expect(screen.getByRole('region', { name: 'Tools' })).toBeInTheDocument();
  });

  it('filters links (F focuses the filter) and counts matches per tab', async () => {
    setup();
    await screen.findByRole('region', { name: 'News' });
    await userEvent.keyboard('f');
    const filter = screen.getByRole('searchbox', { name: 'Filter links' });
    expect(filter).toHaveFocus();
    await userEvent.type(filter, 'zeit');
    expect(screen.getByRole('link', { name: 'Zeitung' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Café Blog' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^Work\W+0 matches$/ })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(filter).toHaveValue('');
  });

  it('shows the cached cockpit when the server is not reachable', async () => {
    setup({ online: false, cache: { dashboard, savedAt: '2026-11-20T08:00:00.000Z' } });
    expect(await screen.findByText(/Hort is not reachable/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'News' })).toBeInTheDocument();
  });

  it('asks to connect first', async () => {
    const deps = setup({ connected: false });
    await userEvent.click(await screen.findByRole('button', { name: 'Open settings' }));
    expect(deps.openOptions).toHaveBeenCalled();
  });
});
