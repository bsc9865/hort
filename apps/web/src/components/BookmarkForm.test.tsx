import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetchRoutes, renderWithQuery } from '../test/render.js';
import { BookmarkForm } from './BookmarkForm.js';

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
  renderWithQuery(<BookmarkForm onSaved={onSaved} onCancel={vi.fn()} />);
  return { fetchMock, created, onSaved };
}

describe('BookmarkForm (create)', () => {
  beforeEach(() => {
    localStorage.removeItem('hort.bookmarkFormMore');
  });

  it('keeps rarely used fields behind "More options" and remembers the choice', async () => {
    setup();
    expect(screen.getByLabelText('Title')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Tags' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Note')).not.toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'More options' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Note')).toBeInTheDocument();
    expect(localStorage.getItem('hort.bookmarkFormMore')).toBe('open');
  });

  it('starts from a prefilled address and title and can place the link in the cockpit', async () => {
    const created: unknown[] = [];
    const placed: unknown[] = [];
    mockFetchRoutes({
      'POST /api/link-preview': () => ({ status: 200, body: preview }),
      'GET /api/dashboard': () => ({
        status: 200,
        body: {
          tabs: [
            {
              id: 'tab1',
              name: 'Work',
              color: null,
              columns: 3,
              groups: [
                {
                  id: 'g1',
                  tabId: 'tab1',
                  name: 'Tools',
                  color: null,
                  column: 1,
                  sortMode: 'manual',
                  items: [],
                },
              ],
            },
          ],
        },
      }),
      'POST /api/bookmarks': async (request) => {
        created.push(await request.json());
        return { status: 201, body: { id: 'new' } };
      },
      'POST /api/dashboard/items': async (request) => {
        placed.push(await request.json());
        return { status: 201, body: {} };
      },
    });
    const onSaved = vi.fn();
    renderWithQuery(
      <BookmarkForm
        initial={{ url: 'https://example.org/article', title: 'From the page' }}
        onSaved={onSaved}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByLabelText('Address (URL)')).toHaveValue('https://example.org/article');
    expect(screen.getByLabelText('Title')).toHaveValue('From the page');
    await userEvent.click(screen.getByRole('button', { name: 'More options' }));
    await userEvent.click(screen.getByLabelText('Catalog (rarely used links)'));
    await userEvent.selectOptions(await screen.findByLabelText('Also add to the cockpit'), 'g1');
    // Cockpit links live in the library.
    expect(screen.getByLabelText('Catalog (rarely used links)')).toBeDisabled();
    expect(screen.getByLabelText('Library')).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(onSaved).toHaveBeenCalled();
    });
    expect(created[0]).toMatchObject({ title: 'From the page', status: 'active' });
    expect(created[0]).not.toHaveProperty('groupId');
    expect(placed).toEqual([{ groupId: 'g1', bookmarkId: 'new' }]);
  });

  it('prefills title and description from the server preview', async () => {
    setup();
    await userEvent.type(screen.getByLabelText('Address (URL)'), 'example.org/article');
    await waitFor(() => {
      expect(screen.getByLabelText('Title')).toHaveValue('Fetched title');
    });
    await userEvent.click(screen.getByRole('button', { name: 'More options' }));
    expect(screen.getByLabelText('Description')).toHaveValue('Fetched description');
    expect(screen.getByRole('status')).toHaveTextContent('Preview loaded.');
  });

  it('keeps what the user typed', async () => {
    setup();
    await userEvent.type(screen.getByLabelText('Title'), 'Mine');
    await userEvent.type(screen.getByLabelText('Address (URL)'), 'example.org/article');
    await userEvent.click(screen.getByRole('button', { name: 'More options' }));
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
    await userEvent.click(screen.getByRole('button', { name: 'More options' }));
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
      tags: [],
      collectionIds: [],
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

describe('BookmarkForm (edit)', () => {
  const bookmark = {
    id: 'b1',
    url: 'https://example.org/article',
    title: 'Stored title',
    description: 'Stored description',
    note: 'Stored note',
    type: 'link' as const,
    status: 'catalog' as const,
    readState: 'unread' as const,
    pinned: false,
    source: 'web' as const,
    faviconUrl: null,
    previewImageUrl: null,
    metadataState: 'done' as const,
    tags: [],
    suggestedTags: [],
    collectionPaths: [],
    collections: [],
    cockpitPlacements: [],
    linkCheck: null,
    archive: null,
    readProgress: null,
    openCount: 0,
    lastOpenedAt: null,
    trashedAt: null,
    remindAt: null,
    watch: null,
    file: null,
    summary: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  function setupEdit() {
    const patches: unknown[] = [];
    const fetchMock = mockFetchRoutes({
      'POST /api/link-preview': () => ({
        status: 200,
        body: { ...preview, finalUrl: 'https://example.org/new' },
      }),
      'PATCH /api/bookmarks/b1': async (request) => {
        patches.push(await request.json());
        return { status: 200, body: bookmark };
      },
    });
    const onSaved = vi.fn();
    renderWithQuery(<BookmarkForm bookmark={bookmark} onSaved={onSaved} onCancel={vi.fn()} />);
    /** Requests other than loading the picker's collections and the AI status. */
    const writesAndPreviews = () =>
      fetchMock.mock.calls
        .map(([input]) => (input instanceof Request ? input : new Request(input)))
        .filter(
          (request) =>
            !(
              request.method === 'GET' &&
              (request.url.endsWith('/api/collections') || request.url.endsWith('/api/ai/status'))
            ),
        );
    return { fetchMock, patches, onSaved, writesAndPreviews };
  }

  it('is prefilled and does not fetch a preview for the unchanged address', async () => {
    const { writesAndPreviews } = setupEdit();
    expect(screen.getByLabelText('Address (URL)')).toHaveValue('https://example.org/article');
    expect(screen.getByLabelText('Title')).toHaveValue('Stored title');
    expect(screen.getByLabelText('Note')).toHaveValue('Stored note');
    expect(screen.getByLabelText('Catalog (rarely used links)')).toBeChecked();
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(writesAndPreviews()).toEqual([]);
  });

  it('sends only the changed fields', async () => {
    const { patches, onSaved } = setupEdit();
    const title = screen.getByLabelText('Title');
    await userEvent.clear(title);
    await userEvent.type(title, 'Better title');
    await userEvent.click(screen.getByLabelText('Library'));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(onSaved).toHaveBeenCalled();
    });
    expect(patches).toEqual([{ title: 'Better title', status: 'active' }]);
  });

  it('keeps stored texts when the address changes and explains the refetch', async () => {
    const { patches } = setupEdit();
    const url = screen.getByLabelText('Address (URL)');
    await userEvent.clear(url);
    await userEvent.type(url, 'https://example.org/new');
    expect(
      await screen.findByText(
        'Favicon and preview image will be fetched again for the new address.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toHaveValue('Stored title');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(patches).toEqual([{ url: 'https://example.org/new' }]);
    });
  });

  it('closes without a request when nothing changed', async () => {
    const { writesAndPreviews, onSaved } = setupEdit();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(onSaved).toHaveBeenCalled();
    });
    expect(writesAndPreviews()).toEqual([]);
  });
});
