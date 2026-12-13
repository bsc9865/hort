import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockFetchRoutes, renderWithQuery } from '../test/render.js';
import { ApiTokensSection } from './ApiTokensSection.js';

const token = {
  id: 't1',
  name: 'Laptop',
  scope: 'read',
  prefix: 'hort_AbCdEf',
  createdAt: '2026-01-02T10:00:00.000Z',
  lastUsedAt: null,
  expiresAt: null,
};

describe('ApiTokensSection', () => {
  it('creates a token and shows its value once', async () => {
    let items: unknown[] = [];
    let sent: unknown;
    mockFetchRoutes({
      'GET /api/tokens': () => ({ status: 200, body: { items } }),
      'POST /api/tokens': async (request) => {
        sent = await request.json();
        items = [{ ...token, id: 't2', name: 'Browser extension', scope: 'write' }];
        return {
          status: 201,
          body: { ...token, name: 'Browser extension', scope: 'write', token: 'hort_secret' },
        };
      },
    });
    renderWithQuery(<ApiTokensSection />);
    expect(await screen.findByText('No tokens yet.')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Expires'), '90');
    await userEvent.click(screen.getByRole('button', { name: 'Create token' }));

    expect(await screen.findByLabelText('New token')).toHaveValue('hort_secret');
    expect(sent).toEqual({ name: 'Browser extension', scope: 'write', expiresInDays: 90 });
    const list = await screen.findByRole('list', { name: 'Your API tokens' });
    expect(within(list).getByText(/Read and write · created/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByLabelText('New token')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create token' })).toBeInTheDocument();
  });

  it('creates a read-only token for an e-reader in one click (OPDS)', async () => {
    let sent: unknown;
    mockFetchRoutes({
      'GET /api/tokens': () => ({ status: 200, body: { items: [] } }),
      'POST /api/tokens': async (request) => {
        sent = await request.json();
        return { status: 201, body: { ...token, name: 'E-reader', token: 'hort_reader' } };
      },
    });
    renderWithQuery(<ApiTokensSection />);
    await userEvent.click(await screen.findByText('Read on an e-reader (OPDS)'));
    expect(screen.getByText(`${window.location.origin}/opds`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create a token for the e-reader' }));
    expect(await screen.findByLabelText('New token')).toHaveValue('hort_reader');
    expect(sent).toEqual({ name: 'E-reader', scope: 'read', expiresInDays: null });
  });

  it('revokes after confirmation', async () => {
    let revoked = false;
    mockFetchRoutes({
      'GET /api/tokens': () => ({ status: 200, body: { items: revoked ? [] : [token] } }),
      'DELETE /api/tokens/t1': () => {
        revoked = true;
        return { status: 204, body: null };
      },
    });
    renderWithQuery(<ApiTokensSection />);
    expect(await screen.findByText(/Read only · created .* · never used/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Revoke: Laptop' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Revoke “Laptop”?');
    expect(revoked).toBe(false);
    await userEvent.click(
      within(screen.getByRole('alert')).getByRole('button', { name: 'Revoke' }),
    );
    expect(await screen.findByText('No tokens yet.')).toBeInTheDocument();
  });
});
