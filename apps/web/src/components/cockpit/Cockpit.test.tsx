import type { Dashboard, DashboardTab } from '@hort/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockFetchRoutes, renderWithQuery } from '../../test/render.js';
import { Cockpit } from './Cockpit.js';
import { TabBar } from './TabBar.js';

const link = (id: string, title: string) => ({
  id,
  color: null,
  bookmark: { id: `b-${id}`, url: `https://${id}.example/`, title, faviconUrl: null },
});

const tab = (
  id: string,
  name: string,
  columns: number,
  groups: DashboardTab['groups'] = [],
): DashboardTab => ({
  id,
  name,
  color: null,
  columns,
  groups,
});

describe('TabBar', () => {
  const tabs = [tab('a', 'Alpha', 1), tab('b', 'Beta', 1), tab('c', 'Gamma', 1)];

  it('follows the WAI-ARIA tabs pattern', async () => {
    const onSelect = vi.fn();
    render(<TabBar tabs={tabs} selectedId="b" onSelect={onSelect} />);
    expect(screen.getByRole('tablist', { name: 'Cockpit tabs' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Beta' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Alpha' })).toHaveAttribute('tabindex', '-1');

    screen.getByRole('tab', { name: 'Beta' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(onSelect).toHaveBeenLastCalledWith('c');
    expect(screen.getByRole('tab', { name: 'Gamma' })).toHaveFocus();
  });

  it('wraps around and supports Home/End', async () => {
    const onSelect = vi.fn();
    render(<TabBar tabs={tabs} selectedId="a" onSelect={onSelect} />);
    screen.getByRole('tab', { name: 'Alpha' }).focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(onSelect).toHaveBeenLastCalledWith('c');
    await userEvent.keyboard('{Home}');
    expect(onSelect).toHaveBeenLastCalledWith('a');
    await userEvent.keyboard('{End}');
    expect(onSelect).toHaveBeenLastCalledWith('c');
  });
});

describe('Cockpit', () => {
  function renderCockpit(
    dashboard: Dashboard,
    collections: unknown[] = [],
    selectedTabId?: string,
    savedBookmarks = 5,
  ) {
    mockFetchRoutes({
      'GET /api/dashboard': () => ({ status: 200, body: dashboard }),
      'GET /api/collections': () => ({ status: 200, body: { items: collections } }),
      'GET /api/bookmarks': () => ({
        status: 200,
        body: { items: [], total: savedBookmarks, nextCursor: null },
      }),
    });
    renderWithQuery(<Cockpit selectedTabId={selectedTabId} onSelectTab={vi.fn()} />);
  }

  it('shows groups in their columns; overflow columns go to the last one', async () => {
    renderCockpit({
      tabs: [
        tab('t1', 'Work', 2, [
          {
            id: 'g1',
            tabId: 't1',
            name: 'Left',
            color: null,
            column: 1,
            sortMode: 'manual',
            items: [link('a', 'A link')],
          },
          {
            id: 'g2',
            tabId: 't1',
            name: 'Right',
            color: 'blue',
            column: 2,
            sortMode: 'manual',
            items: [],
          },
          {
            id: 'g3',
            tabId: 't1',
            name: 'Overflow',
            color: null,
            column: 5,
            sortMode: 'manual',
            items: [],
          },
        ]),
      ],
    });
    const panel = await screen.findByRole('tabpanel', { name: 'Work' });
    const columns = panel.querySelectorAll(':scope > div > div');
    expect(columns).toHaveLength(2);
    expect(
      within(columns[1] as HTMLElement)
        .getAllByRole('heading')
        .map((h) => h.textContent),
    ).toEqual(['Right', 'Overflow']);
    expect(within(panel).getByRole('link', { name: /A link/ })).toHaveAttribute(
      'href',
      'https://a.example/',
    );
    expect(within(panel).getByRole('region', { name: 'Right' })).toHaveTextContent('No links yet.');
  });

  it('selects the tab from the URL and falls back to the first', async () => {
    renderCockpit({ tabs: [tab('t1', 'One', 1), tab('t2', 'Two', 1)] }, [], 'unknown');
    expect(await screen.findByRole('tab', { name: 'One' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('offers "Create from collections" on an empty cockpit when collections exist', async () => {
    renderCockpit({ tabs: [] }, [{ id: 'c1', parentId: null, name: 'Imported', bookmarkCount: 3 }]);
    expect(
      await screen.findByRole('heading', { name: 'Your cockpit is empty' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Create from collections' }),
    ).toBeInTheDocument();
  });

  it('welcomes a brand-new account with three ways to start', async () => {
    renderCockpit({ tabs: [] }, [], undefined, 0);
    expect(await screen.findByRole('heading', { name: 'Welcome to Hort' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Bring your browser bookmarks/ })).toHaveAttribute(
      'href',
      '/settings?section=data',
    );
    expect(screen.getByRole('button', { name: /Save a first page/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Start empty/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Your cockpit is empty' }),
    ).not.toBeInTheDocument();
  });

  it('hides "Create from collections" without collections', async () => {
    renderCockpit({ tabs: [] });
    await screen.findByRole('heading', { name: 'Your cockpit is empty' });
    expect(
      screen.queryByRole('button', { name: 'Create from collections' }),
    ).not.toBeInTheDocument();
  });
});
