import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockFetchRoutes, renderWithQuery } from '../test/render.js';
import { FilterBar } from './FilterBar.js';

describe('FilterBar', () => {
  it('offers every tag, also beyond the first 500', async () => {
    const items = Array.from({ length: 602 }, (_, i) => ({
      id: `t${String(i)}`,
      name: `tag-${String(i).padStart(3, '0')}`,
      parentId: null,
      color: null,
      count: 1,
    }));
    // Like the server: at most `limit` tags.
    mockFetchRoutes({
      'GET /api/tags': (request) => {
        const limit = Number(new URL(request.url).searchParams.get('limit') ?? 20);
        return { status: 200, body: { items: items.slice(0, limit) } };
      },
    });
    renderWithQuery(<FilterBar query="" context="" onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
    const select = screen.getByRole('combobox', { name: 'Tag' });
    expect(await screen.findByRole('option', { name: /tag-601/ })).toBeInTheDocument();
    // "Any tag" plus all 602.
    expect(select.querySelectorAll('option')).toHaveLength(603);
  });
});
