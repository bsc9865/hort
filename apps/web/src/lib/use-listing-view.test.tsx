import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { mockFetchRoutes, renderWithQuery } from '../test/render.js';
import { useListingView } from './use-listing-view.js';

function Probe({ collectionId }: { collectionId?: string }) {
  const view = useListingView(collectionId);
  return (
    <div>
      <p>
        {view.layout} {view.sort} {String(view.canApplyToAll)}
      </p>
      <button
        type="button"
        onClick={() => {
          view.setSort('title');
        }}
      >
        sort by title
      </button>
      <button type="button" onClick={view.applyToAll}>
        apply
      </button>
    </div>
  );
}

const settings = (extra: object) => ({
  status: 200,
  body: { trackOpens: true, libraryView: {}, collectionViews: {}, ...extra },
});

afterEach(() => {
  localStorage.clear();
});

describe('useListingView', () => {
  it('uses a collection’s own view, else the general one', async () => {
    mockFetchRoutes({
      'GET /api/settings': () =>
        settings({
          libraryView: { layout: 'cards', sort: 'mostOpened' },
          collectionViews: { c1: { sort: 'title' } },
        }),
    });
    renderWithQuery(<Probe collectionId="c1" />);
    expect(await screen.findByText('cards title true')).toBeInTheDocument();
  });

  it('remembers a choice for the collection and applies it to all on request', async () => {
    const sent: unknown[] = [];
    mockFetchRoutes({
      'GET /api/settings': () => settings({ collectionViews: { other: { layout: 'list' } } }),
      'PATCH /api/settings': async (request) => {
        const body: unknown = await request.json();
        sent.push(body);
        return settings(body as object);
      },
    });
    renderWithQuery(<Probe collectionId="c1" />);
    await screen.findByText('compact newest true');
    await userEvent.click(screen.getByRole('button', { name: 'sort by title' }));
    await waitFor(() => {
      expect(sent[0]).toEqual({
        collectionViews: { other: { layout: 'list' }, c1: { sort: 'title' } },
      });
    });
    await userEvent.click(screen.getByRole('button', { name: 'apply' }));
    await waitFor(() => {
      expect(sent[1]).toEqual({
        libraryView: { layout: 'compact', sort: 'title' },
        collectionViews: {},
      });
    });
  });

  it('takes over the layouts this browser remembered, once', async () => {
    localStorage.setItem('hort.libraryLayout', 'cards');
    localStorage.setItem('hort.libraryLayout.c9', 'moodboard');
    const sent: unknown[] = [];
    mockFetchRoutes({
      'GET /api/settings': () => settings({}),
      'PATCH /api/settings': async (request) => {
        const body: unknown = await request.json();
        sent.push(body);
        return settings(body as object);
      },
    });
    renderWithQuery(<Probe />);
    await waitFor(() => {
      expect(sent).toEqual([
        { libraryView: { layout: 'cards' }, collectionViews: { c9: { layout: 'moodboard' } } },
      ]);
    });
    expect(localStorage.getItem('hort.libraryLayout')).toBeNull();
  });
});
