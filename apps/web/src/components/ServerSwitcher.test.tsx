import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n.js';
import type { DesktopServer } from '../lib/desktop.js';
import { renderWithQuery } from '../test/render.js';
import { ServerList } from './ServerList.js';
import { ServerSwitcher } from './ServerSwitcher.js';

const app = vi.hoisted(() => ({
  servers: [] as DesktopServer[],
  switchServer: vi.fn((_id: string) => Promise.resolve(true)),
  renameServer: vi.fn((id: string, name: string) => Promise.resolve({ id, name, url: '' })),
  removeServer: vi.fn((_id: string) => Promise.resolve(null)),
}));
vi.mock('../lib/desktop.js', async (original) => {
  const real = await original<typeof import('../lib/desktop.js')>();
  return {
    ...real,
    isDesktop: true,
    desktopInfo: () => Promise.resolve({ serverUrl: null, servers: app.servers }),
    desktop: {
      ...real.desktop,
      switchServer: app.switchServer,
      renameServer: app.renameServer,
      removeServer: app.removeServer,
    },
  };
});

const work: DesktopServer = {
  id: 'w',
  url: 'https://work.example',
  name: 'Work',
  active: true,
  pending: 0,
};
const home: DesktopServer = {
  id: 'h',
  url: 'https://home.example',
  name: 'Home',
  active: false,
  pending: 2,
};

describe('server switching (ADR 0092)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows nothing in the header with a single server', async () => {
    app.servers = [work];
    const { container } = renderWithQuery(<ServerSwitcher />);
    await waitFor(() => {
      expect(container).toBeEmptyDOMElement();
    });
  });

  it('names the active server in the header and switches from its menu', async () => {
    app.servers = [work, home];
    renderWithQuery(<ServerSwitcher />);
    const button = await screen.findByRole('button', { name: 'Server: Work' });
    await userEvent.click(button);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Home' }));
    expect(app.switchServer).toHaveBeenCalledWith('h');
  });

  it('lists the servers with waiting changes and asks before removing one', async () => {
    app.servers = [work, home];
    renderWithQuery(<ServerList servers={app.servers} />);
    expect(screen.getByText('2 changes waiting')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Switch to “Work”' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Switch to “Home”' }));
    expect(app.switchServer).toHaveBeenCalledWith('h');

    await userEvent.click(screen.getByRole('button', { name: 'Rename “Home”' }));
    const field = screen.getByLabelText('Name');
    await userEvent.clear(field);
    await userEvent.type(field, 'Privat');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(app.renameServer).toHaveBeenCalledWith('h', 'Privat');

    await userEvent.click(screen.getByRole('button', { name: 'Remove “Home”' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      '2 changes made without a connection still wait for this server and will be lost.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(app.removeServer).toHaveBeenCalledWith('h');
  });
});
