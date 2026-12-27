import { IMPORT_MAX_BYTES } from '@hort/shared';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockFetchRoutes, renderWithQuery } from '../test/render.js';
import { ImportSection } from './ImportSection.js';

const file = () =>
  new File(['<DL><DT><A HREF="https://a.example/">A</A></DL>'], 'bookmarks.html', {
    type: 'text/html',
  });

describe('ImportSection', () => {
  it('asks for a file first', async () => {
    const fetchMock = mockFetchRoutes({});
    renderWithQuery(<ImportSection />);
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(
      screen.getByLabelText('File with your bookmarks (HTML, CSV, JSON or ZIP)'),
    ).toHaveAccessibleDescription('Please choose a file.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uploads the file and shows a translated summary', async () => {
    // jsdom's FormData cannot be read back from a Node Request; the multipart body itself is
    // covered by the E2E test in a real browser.
    const fetchMock = mockFetchRoutes({
      'POST /api/imports': () => {
        return {
          status: 200,
          body: {
            format: 'netscape',
            created: 670,
            duplicatesSkipped: 0,
            merged: 4,
            invalidSkipped: 1,
            collectionsCreated: 112,
            tagsCreated: 99,
            tabsCreated: 0,
          },
        };
      },
    });
    renderWithQuery(<ImportSection />);
    await userEvent.upload(
      screen.getByLabelText('File with your bookmarks (HTML, CSV, JSON or ZIP)'),
      file(),
    );
    await userEvent.click(screen.getByLabelText('Skip addresses that are already saved'));
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));

    expect(await screen.findByText('670 bookmarks imported')).toBeInTheDocument();
    expect(screen.getByText('4 duplicates in the file merged')).toBeInTheDocument();
    expect(
      screen.getByText('1 entry skipped (no web address, e.g. a bookmarklet or text note)'),
    ).toBeInTheDocument();
    expect(screen.getByText('112 collections created')).toBeInTheDocument();
    expect(screen.getByText('Recognized format: Browser bookmarks (HTML)')).toBeInTheDocument();
    expect(screen.queryByText(/already saved – skipped/)).not.toBeInTheDocument(); // zero counts hidden
    const posts = fetchMock.mock.calls.filter(([input]) => (input as Request).method === 'POST');
    expect(posts).toHaveLength(1);
  });

  it.each([
    { tabsCreated: 0, offered: true },
    { tabsCreated: 11, offered: false },
  ])(
    'offers a cockpit from the collections unless the import brought one ($tabsCreated tabs)',
    async ({ tabsCreated, offered }) => {
      mockFetchRoutes({
        'POST /api/imports': () => ({
          status: 200,
          body: {
            format: 'hort',
            created: 3,
            duplicatesSkipped: 0,
            merged: 0,
            invalidSkipped: 0,
            collectionsCreated: 2,
            tagsCreated: 0,
            tabsCreated,
          },
        }),
      });
      renderWithQuery(<ImportSection />);
      await userEvent.upload(
        screen.getByLabelText('File with your bookmarks (HTML, CSV, JSON or ZIP)'),
        file(),
      );
      await userEvent.click(screen.getByRole('button', { name: 'Import' }));
      expect(await screen.findByText('3 bookmarks imported')).toBeInTheDocument();
      const link = screen.queryByRole('link', { name: 'Build your cockpit from them' });
      if (offered) expect(link).toBeInTheDocument();
      else expect(link).not.toBeInTheDocument();
    },
  );

  it('shows server errors translated', async () => {
    mockFetchRoutes({
      'POST /api/imports': () => ({
        status: 422,
        body: { error: { code: 'INVALID_IMPORT_FILE', message: 'x' } },
      }),
    });
    renderWithQuery(<ImportSection />);
    await userEvent.upload(
      screen.getByLabelText('File with your bookmarks (HTML, CSV, JSON or ZIP)'),
      file(),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This file is not a bookmarks export.',
    );
  });

  it('rejects oversized files before uploading', async () => {
    const fetchMock = mockFetchRoutes({});
    renderWithQuery(<ImportSection />);
    const big = file();
    Object.defineProperty(big, 'size', { value: IMPORT_MAX_BYTES + 1 });
    await userEvent.upload(
      screen.getByLabelText('File with your bookmarks (HTML, CSV, JSON or ZIP)'),
      big,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(screen.getByRole('alert')).toHaveTextContent('The file is too large (maximum 50 MB).');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says when the chosen file is empty', async () => {
    const fetchMock = mockFetchRoutes({});
    renderWithQuery(<ImportSection />);
    const input = screen.getByLabelText('File with your bookmarks (HTML, CSV, JSON or ZIP)');
    await userEvent.upload(input, new File([], 'empty.html', { type: 'text/html' }));
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(input).toHaveAccessibleDescription('This file is empty. Choose the export file again.');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
