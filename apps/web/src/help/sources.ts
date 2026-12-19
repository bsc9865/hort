import { useQuery } from '@tanstack/react-query';
import packageJson from '../../package.json?raw';
import { parseGuide, type Guide, type GuideKind, type GuideLang } from './guide.js';

/** The guides ship with the app, so help works offline and matches this version (ADR 0104). */
const SOURCES: Record<GuideKind, Record<GuideLang, () => Promise<{ default: string }>>> = {
  user: {
    en: () => import('../../../../docs/user-guide.md?raw'),
    de: () => import('../../../../docs/user-guide.de.md?raw'),
  },
  admin: {
    en: () => import('../../../../docs/admin-guide.md?raw'),
    de: () => import('../../../../docs/admin-guide.de.md?raw'),
  },
};

/** The file name of a guide in docs/. */
export const guideFile = (kind: GuideKind, lang: GuideLang) =>
  `${kind}-guide${lang === 'de' ? '.de' : ''}.md`;

export async function loadGuide(kind: GuideKind, lang: GuideLang): Promise<Guide> {
  const { default: markdown } = await SOURCES[kind][lang]();
  return parseGuide(markdown);
}

export const guideQuery = (kind: GuideKind, lang: GuideLang) => ({
  queryKey: ['guide', kind, lang] as const,
  queryFn: () => loadGuide(kind, lang),
  staleTime: Infinity,
  gcTime: Infinity,
});

export function useGuide(kind: GuideKind, lang: GuideLang) {
  return useQuery(guideQuery(kind, lang));
}

/** The guide language for a UI language: German for "de…", English otherwise. */
export const guideLang = (language: string | undefined): GuideLang =>
  language?.toLowerCase().startsWith('de') ? 'de' : 'en';

const version = (JSON.parse(packageJson) as { version: string }).version;

/** Other documents (import, OPDS, …) are opened on GitHub, as of this version. */
export const docsOnGithub = (path: string) =>
  `https://github.com/bsc9865/hort/blob/v${version}/docs/${path.replace(/^\.\//, '')}`;
