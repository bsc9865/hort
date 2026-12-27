import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockFetchRoutes, renderWithQuery } from '../test/render.js';
import { CollectionPicker } from './CollectionPicker.js';

/** More collections than fit on one screen: the import of a big folder tree makes that common. */
const items = Array.from({ length: 120 }, (_, i) => ({
  id: `c${String(i)}`,
  name: `Collection ${String(i)}`,
  path: i < 100 ? `Collection ${String(i)}` : `YouTube / Channel ${String(i)}`,
  smartQuery: null,
  bookmarkCount: 1,
}));

describe('CollectionPicker', () => {
  it('offers every collection, also the ones far down the list', async () => {
    mockFetchRoutes({ 'GET /api/collections': () => ({ status: 200, body: { items } }) });
    renderWithQuery(<CollectionPicker value={[]} onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Collections' }));
    expect(
      await screen.findByRole('option', { name: /YouTube \/ Channel 119/ }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(120);
  });

  it('counts like the sidebar: with the sub-collections', async () => {
    const tree = [
      {
        id: 'yt',
        name: 'YouTube',
        path: 'YouTube',
        parentId: null,
        smartQuery: null,
        bookmarkCount: 0,
      },
      {
        id: 'music',
        name: 'Music',
        path: 'YouTube / Music',
        parentId: 'yt',
        smartQuery: null,
        bookmarkCount: 7,
      },
    ];
    mockFetchRoutes({ 'GET /api/collections': () => ({ status: 200, body: { items: tree } }) });
    renderWithQuery(<CollectionPicker value={[]} onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Collections' }));
    expect(await screen.findByRole('option', { name: 'YouTube' })).toHaveTextContent(/^YouTube7$/);
  });
});
