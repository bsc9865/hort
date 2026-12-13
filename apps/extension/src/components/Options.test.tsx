import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { HortClient } from '../lib/client.js';
import { fakeFetch } from '../test/fake-api.js';
import { Options, type OptionsDeps } from './Options.js';

const user = {
  id: 'u1',
  email: 'ada@example.org',
  role: 'admin',
  locale: 'en',
  createdAt: '2026-01-01T00:00:00.000Z',
};

function setup(granted = true, status = 200, overrides: Partial<OptionsDeps> = {}) {
  const { fetchImpl } = fakeFetch({
    'GET /auth/me': () =>
      status === 200
        ? { status, body: { user } }
        : { status, body: { error: { code: 'UNAUTHORIZED', message: 'bad token' } } },
  });
  const deps: OptionsDeps = {
    loadConnection: () => Promise.resolve(null),
    saveConnection: vi.fn(() => Promise.resolve()),
    requestPermission: vi.fn(() => Promise.resolve(granted)),
    createClient: (c) => new HortClient(c, fetchImpl),
    openUrl: vi.fn(),
    startPairing: vi.fn(() => Promise.resolve()),
    loadPairing: () => Promise.resolve(null),
    watchPairing: () => () => undefined,
    browserName: 'Chrome',
    ...overrides,
  };
  render(<Options deps={deps} />);
  return deps;
}

describe('Options', () => {
  it('connects with Hort: asks for access, starts the pairing and shows the outcome', async () => {
    let notify: () => void = () => undefined;
    let stored: { serverUrl: string; token: string } | null = null;
    const deps = setup(true, 200, {
      watchPairing: (onChange) => {
        notify = onChange;
        return () => undefined;
      },
      loadConnection: () => Promise.resolve(stored),
    });
    await userEvent.type(screen.getByLabelText('Address of your Hort'), 'hort.example.org');
    await userEvent.click(screen.getByRole('button', { name: 'Connect with Hort' }));
    expect(deps.requestPermission).toHaveBeenCalledWith('https://hort.example.org/*');
    expect(deps.startPairing).toHaveBeenCalledWith(
      'https://hort.example.org',
      'Browser extension (Chrome)',
    );
    expect(await screen.findByText(/Confirm the connection in the Hort tab/)).toBeInTheDocument();

    // The background worker stored the connection.
    stored = { serverUrl: 'https://hort.example.org', token: 'hort_paired' };
    notify();
    expect(await screen.findByText('Connected as ada@example.org.')).toBeInTheDocument();
    expect(screen.queryByText(/Confirm the connection/)).not.toBeInTheDocument();
  });

  it('shows why the pairing failed', async () => {
    let notify: () => void = () => undefined;
    const deps = setup(true, 200, {
      watchPairing: (onChange) => {
        notify = onChange;
        return () => undefined;
      },
      loadPairing: () =>
        Promise.resolve({
          serverUrl: 'http://localhost:3000',
          verifier: 'v'.repeat(43),
          state: 's'.repeat(16),
          createdAt: 0,
          error: 'APP_GRANT_INVALID',
        }),
    });
    await userEvent.type(
      screen.getByLabelText('Address of your Hort'),
      'http://localhost:3000{Enter}',
    );
    expect(deps.startPairing).toHaveBeenCalled();
    notify();
    expect(await screen.findByRole('alert')).toHaveTextContent(/expired or was used already/);
  });

  it('asks for access to exactly the server, tests the token and stores the connection', async () => {
    const deps = setup();
    await userEvent.type(screen.getByLabelText('Address of your Hort'), 'hort.example.org/library');
    await userEvent.type(screen.getByLabelText('API token'), 'hort_secret');
    await userEvent.click(screen.getByRole('button', { name: 'Save and test' }));
    expect(await screen.findByText('Connected as ada@example.org.')).toBeInTheDocument();
    expect(deps.requestPermission).toHaveBeenCalledWith('https://hort.example.org/*');
    expect(deps.saveConnection).toHaveBeenCalledWith({
      serverUrl: 'https://hort.example.org',
      token: 'hort_secret',
    });
    expect(screen.getByLabelText('Address of your Hort')).toHaveValue('https://hort.example.org');

    await userEvent.click(screen.getByRole('button', { name: 'Create a token in Hort' }));
    expect(deps.openUrl).toHaveBeenCalledWith('https://hort.example.org/settings#api-tokens');
  });

  it('validates input before asking for anything', async () => {
    const deps = setup();
    await userEvent.type(screen.getByLabelText('Address of your Hort'), 'ftp://x');
    await userEvent.type(screen.getByLabelText('API token'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'Save and test' }));
    expect(screen.getByLabelText('Address of your Hort')).toHaveAccessibleDescription(
      /starting with http/,
    );
    expect(screen.getByLabelText('API token')).toHaveAccessibleDescription(/start with “hort_”/);
    expect(deps.requestPermission).not.toHaveBeenCalled();
  });

  it('does not store a token the server rejects', async () => {
    const deps = setup(true, 401);
    await userEvent.type(screen.getByLabelText('Address of your Hort'), 'http://localhost:3000');
    await userEvent.type(screen.getByLabelText('API token'), 'hort_revoked');
    await userEvent.click(screen.getByRole('button', { name: 'Save and test' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid, expired or revoked/);
    expect(deps.saveConnection).not.toHaveBeenCalled();
  });

  it('explains a denied permission', async () => {
    const deps = setup(false);
    await userEvent.type(screen.getByLabelText('Address of your Hort'), 'http://localhost:3000');
    await userEvent.type(screen.getByLabelText('API token'), 'hort_secret');
    await userEvent.click(screen.getByRole('button', { name: 'Save and test' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission/);
    expect(deps.saveConnection).not.toHaveBeenCalled();
  });

  it('explains a permission request the browser cannot make (Safari, ADR 0099)', async () => {
    const deps = setup();
    vi.mocked(deps.requestPermission).mockImplementation(() => {
      throw new Error('Invalid match pattern');
    });
    await userEvent.type(screen.getByLabelText('Address of your Hort'), 'http://localhost:3000');
    await userEvent.type(screen.getByLabelText('API token'), 'hort_secret');
    await userEvent.click(screen.getByRole('button', { name: 'Save and test' }));
    expect(deps.requestPermission).toHaveBeenCalledWith('http://localhost/*');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /could not ask for access to http:\/\/localhost:3000 \(Invalid match pattern\)/,
    );
    expect(deps.saveConnection).not.toHaveBeenCalled();
  });
});
