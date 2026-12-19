import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { startTour } from '../lib/tour.js';
import { mockFetchRoutes, renderWithQuery } from '../test/render.js';
import { Tour, TOUR_STEPS } from './Tour.js';
import { TourHost } from './TourHost.js';

describe('Tour', () => {
  it('pages through with buttons and arrow keys and finishes on the last step', async () => {
    const onFinish = vi.fn();
    renderWithQuery(<Tour onFinish={onFinish} />);
    expect(screen.getByRole('dialog', { name: 'A quick tour of Hort' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show me' }));
    expect(screen.getByRole('dialog', { name: 'Save anything' })).toBeInTheDocument();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('dialog', { name: 'Your cockpit' })).toBeInTheDocument();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('dialog', { name: 'Save anything' })).toBeInTheDocument();
    for (let i = 2; i < TOUR_STEPS.length; i++) await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByText(`Step ${String(TOUR_STEPS.length)} of 6`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onFinish).toHaveBeenCalledWith(true);
  });

  it('is skipped with Esc', async () => {
    const onFinish = vi.fn();
    renderWithQuery(<Tour onFinish={onFinish} />);
    await userEvent.keyboard('{Escape}');
    expect(onFinish).toHaveBeenCalledWith(false);
  });
});

describe('TourHost', () => {
  const settings = (tour: string) => ({ status: 200, body: { tour } });

  it('starts the tour for a fresh account and settles it when skipped', async () => {
    let saved: unknown;
    mockFetchRoutes({
      'GET /api/settings': () => settings('pending'),
      'GET /api/bookmarks': () => ({
        status: 200,
        body: { items: [], nextCursor: null, total: 0 },
      }),
      'PATCH /api/settings': async (request) => {
        saved = await request.json();
        return settings('done');
      },
    });
    renderWithQuery(<TourHost />);
    await userEvent.click(await screen.findByRole('button', { name: 'Skip' }));
    await waitFor(() => {
      expect(saved).toEqual({ tour: 'done' });
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('only mentions it to an account already in use, and starts on request', async () => {
    mockFetchRoutes({
      'GET /api/settings': () => settings('pending'),
      'GET /api/bookmarks': () => ({
        status: 200,
        body: { items: [{ id: 'b1' }], nextCursor: null, total: 1 },
      }),
    });
    renderWithQuery(<TourHost />);
    expect(
      await screen.findByRole('heading', { name: 'New: help and a quick tour' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Take the tour' }));
    expect(screen.getByRole('dialog', { name: 'A quick tour of Hort' })).toBeInTheDocument();
  });

  it('stays quiet once settled, until started from the help page', async () => {
    mockFetchRoutes({ 'GET /api/settings': () => settings('done') });
    renderWithQuery(<TourHost />);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    startTour();
    expect(await screen.findByRole('dialog', { name: 'A quick tour of Hort' })).toBeInTheDocument();
  });
});
