import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockFetchRoutes, renderWithQuery } from '../test/render.js';
import { BulkBar } from './BulkBar.js';
import { ToastProvider } from './Toast.js';

function renderBar(view: 'library' | 'catalog' | 'trash', selected = ['a', 'b']) {
  const handlers = { onSelectAll: vi.fn(), onSelectNone: vi.fn(), onFinish: vi.fn() };
  renderWithQuery(
    <ToastProvider>
      <BulkBar view={view} selected={selected} loaded={3} {...handlers} />
    </ToastProvider>,
  );
  return handlers;
}

describe('BulkBar', () => {
  it('moves the selection to the trash and undoes it from the toast', async () => {
    const sent: unknown[] = [];
    let undone = false;
    mockFetchRoutes({
      'POST /api/bookmarks/bulk': async (request) => {
        sent.push(await request.json());
        return { status: 200, body: { affected: 2, operationId: 'op1' } };
      },
      'POST /api/bookmarks/bulk/op1/undo': () => {
        undone = true;
        return { status: 200, body: { restored: 2 } };
      },
    });
    const { onSelectNone } = renderBar('library');
    expect(screen.getByText('2 selected')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Move to trash' }));
    expect(sent).toEqual([{ ids: ['a', 'b'], action: { type: 'trash' } }]);
    expect(await screen.findByText('2 bookmarks moved to the trash.')).toBeInTheDocument();
    expect(onSelectNone).toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Undone: 2 bookmarks restored.')).toBeInTheDocument();
    expect(undone).toBe(true);
  });

  it('offers restore in the trash and "to library" in the catalog', async () => {
    const sent: unknown[] = [];
    mockFetchRoutes({
      'POST /api/bookmarks/bulk': async (request) => {
        sent.push(await request.json());
        return { status: 200, body: { affected: 0, operationId: null } };
      },
    });
    renderBar('trash');
    expect(screen.queryByRole('button', { name: 'Tags…' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(sent).toEqual([{ ids: ['a', 'b'], action: { type: 'setStatus', status: 'active' } }]);
    expect(await screen.findByText('Nothing to change.')).toBeInTheDocument();
  });

  it('disables the actions while nothing is selected', () => {
    mockFetchRoutes({});
    const { onSelectAll } = renderBar('catalog', []);
    expect(screen.getByRole('button', { name: 'To library' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tags…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Select all (3)' })).toBeEnabled();
    expect(onSelectAll).not.toHaveBeenCalled();
  });
});
