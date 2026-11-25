import { PASSWORD_MIN_LENGTH } from '@hort/shared';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockFetchJson, renderWithQuery, requestBody } from '../test/render.js';
import { RegisterForm } from './RegisterForm.js';

describe('RegisterForm', () => {
  it('shows the password rule as hint and enforces it', async () => {
    const fetchMock = mockFetchJson(201, {});
    renderWithQuery(<RegisterForm onSuccess={vi.fn()} />);
    const password = screen.getByLabelText('Password');
    expect(password).toHaveAccessibleDescription(
      `At least ${String(PASSWORD_MIN_LENGTH)} characters.`,
    );

    await userEvent.type(screen.getByLabelText('Email'), 'not-an-email');
    await userEvent.type(password, 'short');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(
      'Please enter a valid email address.',
    );
    expect(password).toHaveAccessibleDescription(
      `The password must be at least ${String(PASSWORD_MIN_LENGTH)} characters long.`,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the current UI language as account locale', async () => {
    const fetchMock = mockFetchJson(201, {
      user: {
        id: '1',
        email: 'a@b.de',
        role: 'admin',
        locale: 'en',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    });
    const onSuccess = vi.fn();
    renderWithQuery(<RegisterForm onSuccess={onSuccess} />);

    await userEvent.type(screen.getByLabelText('Email'), 'a@b.de');
    await userEvent.type(screen.getByLabelText('Password'), 'correct horse');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalled();
    });
    expect(await requestBody(fetchMock)).toEqual({
      email: 'a@b.de',
      password: 'correct horse',
      locale: 'en',
    });
  });

  it('shows EMAIL_TAKEN from the server', async () => {
    mockFetchJson(409, { error: { code: 'EMAIL_TAKEN', message: 'x' } });
    renderWithQuery(<RegisterForm onSuccess={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.de');
    await userEvent.type(screen.getByLabelText('Password'), 'correct horse');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'An account with this email already exists.',
    );
  });
});
