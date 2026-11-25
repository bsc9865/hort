import { describe, expect, it } from 'vitest';
import { formatOperator, getOperatorValues, setOperatorValues } from './edit.js';

describe('query editing', () => {
  it('formats and quotes values', () => {
    expect(formatOperator('tag', 'ham radio')).toBe('tag:"ham radio"');
    expect(formatOperator('site', 'github.com', true)).toBe('-site:github.com');
    expect(formatOperator('tag', 'a"b')).toBe('tag:ab');
  });

  it('reads operator values, ignoring negated ones', () => {
    expect(getOperatorValues('tag:dev -tag:old TAG:"mail client" word', 'tag')).toEqual([
      'dev',
      'mail client',
    ]);
  });

  it('replaces values and keeps everything else as typed', () => {
    const query = 'rust "exact phrase" tag:dev -tag:old site:github.com';
    expect(setOperatorValues(query, 'tag', ['cli tools'])).toBe(
      'rust "exact phrase" -tag:old site:github.com tag:"cli tools"',
    );
    expect(setOperatorValues(query, 'site', [])).toBe('rust "exact phrase" tag:dev -tag:old');
    expect(setOperatorValues('', 'type', ['note'])).toBe('type:note');
  });

  it('can replace only matching values of an operator', () => {
    const readStates = new Set(['unread', 'reading', 'read']);
    expect(
      setOperatorValues('is:pinned is:unread x', 'is', ['read'], (v) => readStates.has(v)),
    ).toBe('is:pinned x is:read');
  });
});
