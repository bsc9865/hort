import type { GuideKind, GuideLang } from './guide.js';

interface Topic {
  doc: GuideKind;
  /** The section's anchor in each language (the guides translate their headings). */
  section: Record<GuideLang, string>;
}

const user = (en: string, de: string): Topic => ({ doc: 'user', section: { en, de } });
const admin = (en: string, de: string): Topic => ({ doc: 'admin', section: { en, de } });

/**
 * Where each help button leads (ADR 0104). A test checks that every section exists in both
 * languages, so renaming a heading in the guides cannot break a button unnoticed.
 */
export const HELP_TOPICS = {
  // Pages
  cockpit: user('3-the-cockpit', '3-das-cockpit'),
  library: user('4-the-library', '4-die-bibliothek'),
  search: user('the-search-box', 'das-suchfeld'),
  reader: user('reader-view', 'leseansicht'),
  highlights: user('highlights', 'markierungen'),
  review: user('review-highlights', 'markierungen-wiederholen'),
  tags: user('tags', 'tags'),
  duplicates: user('duplicates', 'duplikate'),
  rules: user('8-rules-automatic-tidying', '8-regeln-automatisch-aufräumen'),
  tidy: user('7-keeping-the-library-alive', '7-die-bibliothek-lebendig-halten'),
  rediscover: user('7-keeping-the-library-alive', '7-die-bibliothek-lebendig-halten'),
  ask: user('10-ai-features-optional', '10-ki-funktionen-optional'),
  // Settings categories
  appearance: user('language-theme-and-look', 'sprache-farbschema-und-aussehen'),
  bookmarks: user('4-the-library', '4-die-bibliothek'),
  data: user('13-your-data-import-and-export', '13-deine-daten-import-und-export'),
  notifications: user('reminders', 'erinnerungen'),
  ai: user('10-ai-features-optional', '10-ki-funktionen-optional'),
  apps: user('12-apps-phone-desktop-and-offline', '12-apps-smartphone-computer-und-offline'),
  sharing: user('9-sharing', '9-teilen'),
  security: user('14-account-and-security', '14-konto-und-sicherheit'),
  account: user('14-account-and-security', '14-konto-und-sicherheit'),
  // Single settings
  import: user('import-settings--import', 'import-einstellungen--import'),
  export: user('export-settings--export', 'export-einstellungen--export'),
  feeds: user(
    'subscribing-to-feeds-settings--import--export',
    'feeds-abonnieren-einstellungen--import--export',
  ),
  backup: user(
    'automatic-backup-settings--import--export',
    'automatische-sicherung-einstellungen--import--export',
  ),
  deadLinks: user('dead-links', 'tote-links'),
  archive: user('the-archive', 'das-archiv'),
  extension: user('11-the-browser-extension', '11-die-browser-erweiterung'),
  bookmarklet: user('with-the-bookmarklet', 'mit-dem-bookmarklet'),
  desktop: user('desktop-app-windows-macos-linux', 'desktop-app-windows-macos-linux'),
  email: user('by-e-mail', 'per-e-mail'),
  // Administration
  adminUsers: admin('5-users-and-access', '5-nutzer-und-zugang'),
  adminSso: admin('single-sign-on-openid-connect', 'single-sign-on-openid-connect'),
  adminSharing: admin('public-links-and-feeds', 'öffentliche-links-und-feeds'),
  adminMail: admin(
    '6-e-mail-password-reset-digests-save-by-e-mail',
    '6-e-mail-passwort-zurücksetzen-zusammenfassungen-speichern-per-e-mail',
  ),
  adminBackup: admin('automatic-backups', 'automatische-backups'),
  adminAi: admin('8-ai-optional', '8-ki-optional'),
} satisfies Record<string, Topic>;

export type HelpTopic = keyof typeof HELP_TOPICS;
