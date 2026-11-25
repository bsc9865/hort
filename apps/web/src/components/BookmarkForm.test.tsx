import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockFetchRoutes, renderWithQuery } from '../test/render.js';
import { AddBookmarkForm } from './AddBookmarkForm.js';

const preview = {
  finalUrl: 'https://example.org/article',
  title: 'Fetched title',
  description: 'Fetched description',
  faviconUrl: '/api/assets/abc',
  previewImageUrl: null,
  existingBookmarkId: null,
};

function setup(previewBody: unknown = preview, previewStatus = 200) {
  const created: unknown[] = [];
  const fetchMock = mockFetchRoutes({
    'POST /api/link-preview': () => ({ status: previewStatus, body: previewBody }),
    'POST /api/bookmarks': async (request) => {
      created.push(await request.json());
      return { status: 201, body: { id: '1' } };
    },
  });
  const onSaved = vi.fn();
  renderWithQuery(<AddBookmarkForm onSaved={onSaved} onCancel={vi.fn()} />);
  return { fetchMock, created, onSaved };
}

describe('AddBookmarkForm', () => {
  it('prefills title and description from the server preview', async () => {
    setup();
    await userEvent.type(screen.getByLabelText('Address (URL)'), 'example.org/article');
    await waitFor(() => {
      expect(screen.getByLabelText('Title')).toHaveValue('Fetched title');
    });
    expect(screen.getByLabelText('Description')).toHaveValue('Fetched description');
    expect(screen.getByRole('status')).toHaveTextContent('Preview loaded.');
  });

  it('keeps what the user typed', async () => {
    setup();
    await userEvent.type(screen.getByLabelText('Title'), 'Mine');
    await userEvent.type(screen.getByLabelText('Address (URL)'), 'example.org/article');
    await waitFor(() => {
      expect(screen.getByLabelText('Description')).toHaveValue('Fetched description');
    });
    expect(screen.getByLabelText('Title')).toHaveValue('Mine');
  });

  it('points out URLs that are already saved', async () => {
    setup({ ...preview, existingBookmarkId: 'b1' });
    await userEvent.type(screen.getByLabelText('Address (URL)'), 'example.org/article');
    expect(await screen.findByText('You already saved this address.')).toBeInTheDocument();
  });

  it('still allows saving when no preview is available', async () => {
    const { created, onSaved } = setup({ error: { code: 'FETCH_FAILED', message: 'x' } }, 502);
    await userEvent.type(screen.getByLabelText('Address (URL)'), 'example.org/offline');
    expect(await screen.findByText(/No preview available/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Title'), 'Offline page');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(onSaved).toHaveBeenCalled();
    });
    expect(created[0]).toMatchObject({
      url: 'https://example.org/offline',
      title: 'Offline page',
      source: 'web',
    });
  });

  it('sends the chosen target, note and the full URL', async () => {
    const { created } = setup();
    await userEvent.type(screen.getByLabelText('Address (URL)'), 'https://example.org/article');
    await userEvent.type(screen.getByLabelText('Note'), 'Read later');
    await userEvent.click(screen.getByLabelText('Catalog (rarely used links)'));
    await waitFor(() => {
      expect(screen.getByLabelText('Title')).toHaveValue('Fetched title');
    });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(created).toHaveLength(1);
    });
    expect(created[0]).toEqual({
      url: 'https://example.org/article',
      title: 'Fetched title',
      description: 'Fetched description',
      note: 'Read later',
      status: 'catalog',
      source: 'web',
    });
  });

  it('validates the URL before saving', async () => {
    const { fetchMock } = setup();
    await userEvent.type(screen.getByLabelText('Address (URL)'), 'not a url');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByLabelText('Address (URL)')).toHaveAccessibleDescription(
      'Please enter a valid web address (http or https).',
    );
    const saves = fetchMock.mock.calls.filter(
      ([input]) =>
        input instanceof Request && input.method === 'POST' && input.url.endsWith('/api/bookmarks'),
    );
    expect(saves).toHaveLength(0);
  });
});
