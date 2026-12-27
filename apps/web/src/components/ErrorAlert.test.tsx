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
