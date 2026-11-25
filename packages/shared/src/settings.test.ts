import { describe, expect, it } from 'vitest';
import { parseUserSettings, TRASH_RETENTION_DEFAULT_DAYS } from './settings.js';

describe('parseUserSettings', () => {
  it('falls back to defaults for missing or invalid values', () => {
    expect(parseUserSettings({})).toEqual({ trashRetentionDays: TRASH_RETENTION_DEFAULT_DAYS });
    expect(parseUserSettings(null)).toEqual({ trashRetentionDays: TRASH_RETENTION_DEFAULT_DAYS });
    expect(parseUserSettings({ trashRetentionDays: -1 })).toEqual({
      trashRetentionDays: TRASH_RETENTION_DEFAULT_DAYS,
    });
    expect(parseUserSettings({ trashRetentionDays: 'x' })).toEqual({
      trashRetentionDays: TRASH_RETENTION_DEFAULT_DAYS,
    });
  });

  it('keeps valid values and drops unknown keys', () => {
    expect(parseUserSettings({ trashRetentionDays: 0, other: true })).toEqual({
      trashRetentionDays: 0,
    });
  });
});
