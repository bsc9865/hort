import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import '../i18n.js';
import type { UpdateState } from '../lib/desktop-update.js';
import { UpdateNotice } from './DesktopUpdateBanner.js';

const actions = vi.hoisted(() => ({
  setAutoCheck: vi.fn(() => Promise.resolve()),
  installUpdate: vi.fn(() => Promise.resolve()),
}));
vi.mock('../lib/desktop-update.js', async (original) => ({
  ...(await original<typeof import('../lib/desktop-update.js')>()),
  ...actions,
}));

const base: UpdateState = {
  ready: true,
  autoCheck: true,
  available: null,
  upToDate: false,
  checking: false,
  installing: false,
  error: null,
};
const available = { version: '1.2.0', currentVersion: '1.1.0', notes: null };

describe('UpdateNotice', () => {
  it('asks once whether the app may look for updates', async () => {
    render(<UpdateNotice update={{ ...base, autoCheck: null }} />);
    expect(screen.getByRole('status')).toHaveTextContent(/asks GitHub once a day/);
    await userEvent.click(screen.getByRole('button', { name: 'Yes, check automatically' }));
    expect(actions.setAutoCheck).toHaveBeenCalledWith(true);
    await userEvent.click(screen.getByRole('button', { name: 'No' }));
    expect(actions.setAutoCheck).toHaveBeenCalledWith(false);
  });

  it('shows nothing outside the main window or without an update', () => {
    const { container, rerender } = render(
      <UpdateNotice update={{ ...base, ready: false, autoCheck: null }} />,
    );
    expect(container).toBeEmptyDOMElement();
    rerender(<UpdateNotice update={base} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('offers a found update and shows the download progress', async () => {
    const { rerender } = render(<UpdateNotice update={{ ...base, available }} />);
    expect(screen.getByRole('status')).toHaveTextContent('Hort 1.2.0 is available.');
    await userEvent.click(screen.getByRole('button', { name: 'Update and restart' }));
    expect(actions.installUpdate).toHaveBeenCalled();
    rerender(<UpdateNotice update={{ ...base, available, installing: { percent: 42 } }} />);
    expect(screen.getByRole('status')).toHaveTextContent('Downloading the update… 42 %');
  });

  it('links to the release page when installing failed', () => {
    render(<UpdateNotice update={{ ...base, available, error: 'install' }} />);
    expect(screen.getByRole('status')).toHaveTextContent(/could not be installed/);
    expect(screen.getByRole('button', { name: 'Release page' })).toBeInTheDocument();
  });
});
