import { describe, expect, it } from 'vitest';
import { parseUserSettings, TRASH_RETENTION_DEFAULT_DAYS } from './settings.js';

const defaults = {
  trashRetentionDays: TRASH_RETENTION_DEFAULT_DAYS,
  linkCheckEnabled: true,
  waybackLookup: false,
  waybackSave: false,
  archiveOnSave: true,
  archiveRespectNoarchive: true,
  archivePdf: false,
  archiveExcludedDomains: [],
  readerFont: 'serif',
  readerFontSize: 19,
  readerWidth: 'medium',
  readerTheme: 'auto',
  aiSemanticSearch: true,
  aiTagSuggestions: true,
  aiSummaries: true,
  aiChat: true,
  aiOrganize: true,
  trackOpens: true,
  catalogSuggestMonths: 6,
  mailDigest: 'off',
  customCss: '',
  tour: 'pending',
  libraryView: {},
  collectionViews: {},
};

describe('parseUserSettings', () => {
  it('falls back to defaults for missing or invalid values', () => {
    expect(parseUserSettings({})).toEqual({ ...defaults });
    expect(parseUserSettings(null)).toEqual({ ...defaults });
    expect(parseUserSettings({ trashRetentionDays: -1, linkCheckEnabled: 'no' })).toEqual(defaults);
    expect(parseUserSettings({ trashRetentionDays: 'x' })).toEqual(defaults);
  });

  it('keeps valid values and drops unknown keys', () => {
    expect(
      parseUserSettings({ trashRetentionDays: 0, linkCheckEnabled: false, other: true }),
    ).toEqual({ ...defaults, trashRetentionDays: 0, linkCheckEnabled: false });
  });
});
