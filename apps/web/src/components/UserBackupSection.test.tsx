import i18n from 'i18next';
import { describe, expect, it } from 'vitest';
import { failureText } from './UserBackupSection.js';

describe('failureText', () => {
  const t = i18n.t.bind(i18n);

  it('explains a failed backup in the reader’s language', () => {
    const refused = {
      error: 'connect ECONNREFUSED 127.0.0.1:9',
      reason: 'unreachable',
      status: null,
    } as const;
    expect(failureText(t, refused)).toBe(
      'the server could not be reached. Check the address, and that the server is running.',
    );
    expect(failureText(t, { error: 'x', reason: 'unauthorized', status: 401 })).toContain(
      'HTTP 401',
    );
  });

  it('keeps the technical text for other failures and older runs', () => {
    expect(failureText(t, { error: 'disk full', reason: 'other', status: null })).toBe('disk full');
    expect(failureText(t, { error: 'old', reason: null, status: null })).toBe('old');
  });
});
