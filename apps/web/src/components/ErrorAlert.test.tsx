import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '../api/client.js';
import { ErrorAlert, fieldProblems } from './ErrorAlert.js';

describe('ErrorAlert', () => {
  it('names the wrong fields of a validation error', () => {
    const error = new ApiRequestError('VALIDATION_FAILED', 400, [
      { path: ['host'], code: 'required' },
      { path: ['webdav', 'url'], code: 'custom' },
      { path: ['unknown'], code: 'required' },
    ]);
    render(<ErrorAlert error={error} fields={{ host: 'SMTP server', 'webdav.url': 'Address' }} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Please check your input.');
    expect(alert).toHaveTextContent('SMTP server: missing');
    expect(alert).toHaveTextContent('Address: not valid');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('stays a plain message without field labels', () => {
    render(
      <ErrorAlert
        error={new ApiRequestError('VALIDATION_FAILED', 400, [{ path: ['host'], code: 'x' }])}
      />,
    );
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});

describe('fieldProblems', () => {
  it('matches the whole path first, then its last part, and names each field once', () => {
    expect(
      fieldProblems(
        [
          { path: ['s3', 'bucket'], code: 'required' },
          { path: ['name'], code: 'too_big' },
          { path: ['name'], code: 'too_small' },
          { path: ['local', 'path'], code: 'not_absolute' },
        ],
        { 's3.bucket': 'Bucket', name: 'Name', path: 'Folder' },
      ),
    ).toEqual([
      { label: 'Bucket', kind: 'required' },
      { label: 'Name', kind: 'tooLong' },
      { label: 'Folder', kind: 'notAbsolute' },
    ]);
  });
});

describe('ErrorAlert for imports', () => {
  it('says why a file could not be imported', () => {
    const error = new ApiRequestError('INVALID_IMPORT_FILE', 422, [
      { path: ['file'], code: 'invalid_json' },
    ]);
    render(<ErrorAlert error={error} />);
    expect(screen.getByRole('alert')).toHaveTextContent('The JSON file is damaged');
  });

  it('falls back to the general message for an unknown reason', () => {
    render(<ErrorAlert error={new ApiRequestError('INVALID_IMPORT_FILE', 422, [])} />);
    expect(screen.getByRole('alert')).toHaveTextContent('not a bookmarks export');
  });

  it('says what exactly went wrong when the server names a reason', () => {
    const wrong = new ApiRequestError('INVALID_CREDENTIALS', 401, [
      { path: ['password'], code: 'wrong_password' },
    ]);
    const { unmount } = render(<ErrorAlert error={wrong} />);
    expect(screen.getByRole('alert')).toHaveTextContent('The password is not correct.');
    unmount();
    render(
      <ErrorAlert
        error={new ApiRequestError('NOT_FOUND', 404, [{ path: ['email'], code: 'no_account' }])}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'There is no account with this email address on this server.',
    );
  });
});
