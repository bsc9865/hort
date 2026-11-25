import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockFetchRoutes, renderWithQuery } from '../test/render.js';
import { ShareManager } from './ShareManager.js';

const share = {
  id: 's1',
  kind: 'collection',
  targetId: 'c1',
  targetName: 'Radio',
  token: 'tok_abcdefghijklmnopqrstuvwx',
  hasPassword: true,
  includeSubcollections: true,
  includeNotesAndTags: false,
  expiresAt: null,
  viewCount: 3,
  lastViewedAt: null,
  createdAt: '2026-01-02T10:00:00.000Z',
};

describe('ShareManager', () => {
  it('creates a link with private defaults and lists it', async () => {
    let items: unknown[] = [];
    let sent: unknown;
    mockFetchRoutes({
      'GET /api/shares': () => ({ status: 200, body: { items } }),
      'POST /api/shares': async (request) => {
        sent = await request.json();
        items = [share];
        return { status: 201, body: share };
      },
    });
    renderWithQuery(<ShareManager kind="collection" targetId="c1" targetName="Radio" />);
    expect(await screen.findByText('Not shared yet.')).toBeInTheDocument();
    expect(screen.getByLabelText('Show notes and tags')).not.toBeChecked();
    expect(screen.getByLabelText('Include sub-collections')).toBeChecked();

    await userEvent.type(screen.getByLabelText('Password (optional)'), 'abc');
    await userEvent.click(screen.getByRole('button', { name: 'Create link' }));
    expect(screen.getByLabelText('Password (optional)')).toHaveAccessibleDescription(
      /At least 4 characters/,
    );
    expect(sent).toBeUndefined();

    await userEvent.type(screen.getByLabelText('Password (optional)'), 'd');
    await userEvent.selectOptions(screen.getByLabelText('Link expires'), '7');
    await userEvent.click(screen.getByRole('button', { name: 'Create link' }));
    expect(
      await screen.findByRole('link', { name: /\/s\/tok_abcdefghijklmnopqrstuvwx$/ }),
    ).toBeInTheDocument();
    expect(sent).toEqual({
      kind: 'collection',
      targetId: 'c1',
      password: 'abcd',
      expiresInDays: 7,
      includeSubcollections: true,
      includeNotesAndTags: false,
    });
    expect(screen.getByText(/3 views · password protected/)).toBeInTheDocument();
  });

  it('offers no sub-collection option for tabs and revokes after confirmation', async () => {
    let revoked = false;
    mockFetchRoutes({
      'GET /api/shares': () => ({
        status: 200,
        body: { items: revoked ? [] : [{ ...share, kind: 'tab', targetName: 'Daily' }] },
      }),
      'DELETE /api/shares/s1': () => {
        revoked = true;
        return { status: 204, body: null };
      },
    });
    renderWithQuery(<ShareManager kind="tab" targetId="t1" targetName="Daily" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke link: Daily' }));
    expect(screen.queryByLabelText('Include sub-collections')).not.toBeInTheDocument();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Revoke this link to “Daily”?');
    await userEvent.click(within(alert).getByRole('button', { name: 'Revoke' }));
    expect(await screen.findByText('Not shared yet.')).toBeInTheDocument();
  });
});
