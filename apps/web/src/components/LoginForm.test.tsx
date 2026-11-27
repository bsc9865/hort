import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n.js';
import { mockFetchJson, mockFetchRoutes, renderWithQuery, requestBody } from '../test/render.js';
import { LoginForm } from './LoginForm.js';

const user = {
  id: '1',
  email: 'ada@example.org',
  role: 'admin',
  locale: 'en',
  createdAt: '2026-01-01T00:00:00.000Z',
};

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('LoginForm', () => {
  it('validates before sending and links errors to the fields', async () => {
    const fetchMock = mockFetchJson(200, { user });
    renderWithQuery(<LoginForm onSuccess={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const email = screen.getByLabelText('Email');
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveAccessibleDescription('This field is required.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('signs in and reports the user', async () => {
    const fetchMock = mockFetchJson(200, { user });
    const onSuccess = vi.fn();
    renderWithQuery(<LoginForm onSuccess={onSuccess} />);

    await userEvent.type(screen.getByLabelText('Email'), 'ada@example.org');
    await userEvent.type(screen.getByLabelText('Password'), 'correct horse');
    await userEvent.keyboard('{Enter}');

    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledWith(user);
    });
    expect(await requestBody(fetchMock)).toEqual({
      email: 'ada@example.org',
      password: 'correct horse',
    });
  });

  it('asks for the second factor when two-factor sign-in is on', async () => {
    mockFetchRoutes({
      'POST /api/auth/login': () => ({
        status: 202,
        body: { twoFactorRequired: true, challenge: 'c1' },
      }),
      'POST /api/auth/login/2fa': () => ({ status: 200, body: { user } }),
    });
    const onSuccess = vi.fn();
    renderWithQuery(<LoginForm onSuccess={onSuccess} />);
    await userEvent.type(screen.getByLabelText('Email'), 'ada@example.org');
    await userEvent.type(screen.getByLabelText('Password'), 'correct horse');
    await userEvent.keyboard('{Enter}');

    const code = await screen.findByLabelText('Code');
    expect(code).toHaveFocus();
    expect(onSuccess).not.toHaveBeenCalled();
    await userEvent.type(code, '123 456{Enter}');
    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledWith(user);
    });
  });

  it('shows the translated API error', async () => {
    mockFetchJson(401, { error: { code: 'INVALID_CREDENTIALS', message: 'x' } });
    await i18n.changeLanguage('de');
    renderWithQuery(<LoginForm onSuccess={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('E-Mail'), 'ada@example.org');
    await userEvent.type(screen.getByLabelText('Passwort'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Anmelden' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('E-Mail oder Passwort ist falsch.');
  });

  it('shows a network error when the server is unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    renderWithQuery(<LoginForm onSuccess={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Email'), 'ada@example.org');
    await userEvent.type(screen.getByLabelText('Password'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The server could not be reached');
  });
});
