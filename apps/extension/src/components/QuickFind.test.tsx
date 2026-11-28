import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { QuickFind, type QuickFindDeps } from './QuickFind.js';

const connection = { serverUrl: 'https://hort.example.org', token: 'hort_secret' };

function setup(connected = true) {
  const search = vi.fn((query: string) =>
    Promise.resolve(
      query.startsWith('ru')
        ? [
            { id: '1', url: 'https://rust.example/', title: 'Rust book' },
            { id: '2', url: 'https://cargo.example/', title: '' },
          ]
        : [],
    ),
  );
  const recordOpen = vi.fn((_id: string) => Promise.resolve());
  const deps: QuickFindDeps = {
    loadConnection: () => Promise.resolve(connected ? connection : null),
    createClient: () => ({ search, recordOpen }),
    openUrl: vi.fn(),
    openOptions: vi.fn(),
    close: vi.fn(),
  };
  render(<QuickFind deps={deps} />);
  return { deps, search, recordOpen };
}

describe('QuickFind', () => {
  it('finds bookmarks while typing and opens the chosen one with the keyboard', async () => {
    const user = userEvent.setup();
    const { deps, search, recordOpen } = setup();
    const box = await screen.findByRole('combobox', { name: 'Search bookmarks' });
    expect(box).toHaveFocus();
    await user.type(box, 'rust');
    // Results arrive after a short pause in typing.
    await waitFor(() => {
      expect(screen.getAllByRole('option')).toHaveLength(3);
    });
    const options = screen.getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([
      'Rust bookhttps://rust.example/',
      'https://cargo.example/https://cargo.example/',
      'Search the library for “rust”',
    ]);
    expect(search).toHaveBeenLastCalledWith('rust', 8);
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}');
    expect(box).toHaveAttribute('aria-activedescendant', options[1]?.id);
    await user.keyboard('{Enter}');
    expect(deps.openUrl).toHaveBeenCalledWith('https://cargo.example/');
    expect(recordOpen).toHaveBeenCalledWith('2');
    expect(deps.close).toHaveBeenCalled();
  });

  it('searches the library when nothing matches, and Escape closes', async () => {
    const user = userEvent.setup();
    const { deps } = setup();
    const box = await screen.findByRole('combobox');
    await user.type(box, 'zzz');
    await waitFor(() => {
      expect(screen.getAllByRole('option')).toHaveLength(1);
    });
    await user.keyboard('{Enter}');
    expect(deps.openUrl).toHaveBeenCalledWith('https://hort.example.org/library?q=zzz');
    await user.keyboard('{Escape}');
    expect(deps.close).toHaveBeenCalledTimes(2);
  });

  it('asks to connect first', async () => {
    const user = userEvent.setup();
    const { deps } = setup(false);
    await user.click(await screen.findByRole('button', { name: 'Open settings' }));
    expect(deps.openOptions).toHaveBeenCalled();
  });
});
