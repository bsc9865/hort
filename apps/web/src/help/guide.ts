/**
 * The user and administrator guides (docs/*.md) inside the app (ADR 0104): split into chapters
 * (##) and sections (###) with the anchors GitHub gives them, so links between the guides and
 * the help buttons can point at the same places as on GitHub.
 */

export type GuideKind = 'user' | 'admin';
export type GuideLang = 'en' | 'de';

export interface GuideSection {
  /** GitHub's anchor of the heading, e.g. "3-the-cockpit" or "filter". */
  id: string;
  level: 2 | 3;
  title: string;
  /** The Markdown below the heading, up to the next ## or ### heading. */
  body: string;
  /** The id of the chapter (## section) it belongs to; its own id for a chapter. */
  chapter: string;
}

export interface Guide {
  title: string;
  /** The text before the first chapter (without the table of contents). */
  intro: string;
  sections: GuideSection[];
}

/** GitHub's heading anchor: lower case, punctuation dropped, spaces to dashes. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-');
}

/** The heading text as shown: Markdown emphasis, code ticks and links reduced to their text. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/<kbd>([^<]*)<\/kbd>/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]/g, '')
    .trim();
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const FENCE = /^\s*```/;

/** A section that only lists links to the chapters ("Contents"): the app shows its own. */
function isTableOfContents(body: string): boolean {
  const lines = body
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && line !== '---');
  return (
    lines.length > 0 && lines.every((line) => /^(\d+\.|[-*])\s+\[[^\]]+\]\(#[^)]+\)$/.test(line))
  );
}

/** Splits a guide into its title, intro and sections. */
export function parseGuide(markdown: string): Guide {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let title = '';
  const intro: string[] = [];
  const sections: GuideSection[] = [];
  const used = new Map<string, number>();
  let current: GuideSection | null = null;
  let buffer: string[] = [];
  /** Where the next line goes: the intro until the first heading, then the section. */
  let target = intro;
  let chapter = '';
  let fenced = false;

  const finish = (next: GuideSection | null) => {
    if (current) {
      current.body = buffer
        .join('\n')
        .trim()
        .replace(/\n-{3,}$/, '')
        .trim();
      if (!isTableOfContents(current.body)) sections.push(current);
    }
    current = next;
    buffer = [];
    target = next ? buffer : intro;
  };

  for (const line of lines) {
    if (FENCE.test(line)) fenced = !fenced;
    const heading = fenced ? null : HEADING.exec(line);
    const level = heading?.[1]?.length ?? 0;
    if (heading && level === 1 && title === '') {
      title = plainText(heading[2] ?? '');
      continue;
    }
    if (heading && (level === 2 || level === 3)) {
      const text = heading[2] ?? '';
      const base = slugify(text);
      const seen = used.get(base) ?? 0;
      used.set(base, seen + 1);
      const id = seen === 0 ? base : `${base}-${String(seen)}`;
      if (level === 2) chapter = id;
      finish({
        id,
        level,
        title: plainText(text),
        body: '',
        chapter: level === 2 ? id : chapter || id,
      });
      continue;
    }
    target.push(line);
  }
  finish(null);
  return {
    title,
    intro: intro
      .join('\n')
      .trim()
      .replace(/\n-{3,}$/, '')
      .trim(),
    sections,
  };
}

/** The chapter with its sections, for the section id (a chapter's or one of its sections'). */
export function chapterOf(guide: Guide, id: string): GuideSection[] {
  const section = guide.sections.find((item) => item.id === id);
  if (!section) return [];
  return guide.sections.filter((item) => item.chapter === section.chapter);
}

export interface SearchHit {
  section: GuideSection;
  /** A short piece of text around the first match. */
  excerpt: string;
}

/** Sections whose title or text contains every word of the query (case and accents ignored). */
export function searchGuide(guide: Guide, query: string, limit = 30): SearchHit[] {
  const fold = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const hits: { hit: SearchHit; score: number }[] = [];
  for (const section of guide.sections) {
    const text = plainText(section.body).replace(/\s+/g, ' ');
    const title = fold(section.title);
    const haystack = `${title} ${fold(text)}`;
    if (!words.every((word) => haystack.includes(word))) continue;
    const first = fold(text).indexOf(words[0] ?? '');
    const start = Math.max(0, first - 60);
    const excerpt =
      first < 0
        ? text.slice(0, 140)
        : `${start > 0 ? '…' : ''}${text.slice(start, start + 160).trim()}${
            start + 160 < text.length ? '…' : ''
          }`;
    // Matches in the title first.
    const score = words.filter((word) => title.includes(word)).length;
    hits.push({ hit: { section, excerpt }, score });
  }
  return hits
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.hit);
}
