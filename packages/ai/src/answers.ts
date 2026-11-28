import type { ChatMessage } from './provider.js';

/** Characters of page text sent for a summary (most models handle ~8k tokens). */
export const SUMMARY_INPUT_MAX = 12_000;
/** Characters of each bookmark shown to the model when answering a question. */
export const ASK_SOURCE_MAX = 1500;

const LANGUAGE: Record<string, string> = { de: 'German', en: 'English' };

/** Asks for a short summary of an archived page (ADR 0063). */
export function summaryPrompt(
  page: { title: string; url: string; text: string },
  locale: string,
): ChatMessage[] {
  const language = LANGUAGE[locale] ?? 'English';
  return [
    {
      role: 'system',
      content: [
        'You summarize web pages for a personal bookmark manager.',
        `Write 3 to 5 sentences in ${language}: what the page is about and its key points.`,
        'No introduction like "This page", no headings, no lists, no links. Do not invent facts.',
      ].join(' '),
    },
    {
      role: 'user',
      content: `Title: ${page.title}\nURL: ${page.url}\n\n${page.text.replace(/\s+/g, ' ').trim().slice(0, SUMMARY_INPUT_MAX)}`,
    },
  ];
}

/** Cleans a model's summary: no wrapping quotes or "Summary:" prefix, collapsed blank lines. */
export function cleanSummary(text: string): string {
  return text
    .trim()
    .replace(/^(summary|zusammenfassung)\s*:\s*/i, '')
    .replace(/^["“„]|["”“]$/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface AskSource {
  title: string;
  url: string;
  text: string;
}

/**
 * Answers a question from the person's own bookmarks only (ADR 0063): numbered sources, cited
 * as [1], [2] …; "I don't know" when they do not say.
 */
export function askPrompt(
  question: string,
  sources: AskSource[],
  history: ChatMessage[],
  locale: string,
): ChatMessage[] {
  const language = LANGUAGE[locale] ?? 'English';
  const context = sources
    .map(
      (source, index) =>
        `[${String(index + 1)}] ${source.title}\n${source.url}\n${source.text.replace(/\s+/g, ' ').trim().slice(0, ASK_SOURCE_MAX)}`,
    )
    .join('\n\n');
  return [
    {
      role: 'system',
      content: [
        "You answer questions about the user's saved bookmarks, using only the numbered sources below.",
        'Cite every statement with the source numbers in square brackets, like [1] or [2][3].',
        'If the sources do not answer the question, say so briefly and do not guess.',
        `Answer in ${language}, concisely; Markdown is allowed.`,
        '',
        sources.length > 0 ? `Sources:\n\n${context}` : 'There are no matching sources.',
      ].join('\n'),
    },
    ...history,
    { role: 'user', content: question },
  ];
}

/** The source numbers an answer cites, in order of first use, within 1…count. */
export function citedSources(answer: string, count: number): number[] {
  const seen: number[] = [];
  for (const match of answer.matchAll(/\[(\d{1,3})\]/g)) {
    const n = Number(match[1]);
    if (n >= 1 && n <= count && !seen.includes(n)) seen.push(n);
  }
  return seen;
}

/** Bookmarks without a collection shown to the model at once (ADR 0064). */
export const ORGANIZE_BATCH = 60;

/**
 * Asks where bookmarks without a collection belong (ADR 0064): one of the existing collection
 * paths, or a new collection, or nowhere. JSON answer with the bookmark numbers.
 */
export function organizePrompt(
  items: { title: string; site: string; tags: string[] }[],
  collections: string[],
  locale: string,
): ChatMessage[] {
  const language = LANGUAGE[locale] ?? 'English';
  return [
    {
      role: 'system',
      content: [
        'You sort bookmarks into the collections (folders) of a personal bookmark manager.',
        'For each numbered bookmark, choose the best fitting existing collection path exactly as written.',
        `If none fits but several bookmarks share a clear topic, you may propose a new top-level collection named "NEW: <name>" (name in ${language}, short).`,
        'Leave out bookmarks that fit nowhere. Do not invent bookmark numbers.',
        'Answer with JSON only, like {"assign": [{"b": 1, "c": "Work / Tools"}, {"b": 2, "c": "NEW: Recipes"}]}.',
      ].join(' '),
    },
    {
      role: 'user',
      content: [
        collections.length > 0
          ? `Existing collections:\n${collections.map((c) => `- ${c}`).join('\n')}`
          : 'There are no collections yet.',
        '',
        'Bookmarks:',
        ...items.map(
          (item, index) =>
            `${String(index + 1)}. ${item.title} (${item.site})${item.tags.length > 0 ? ` #${item.tags.join(' #')}` : ''}`,
        ),
      ].join('\n'),
    },
  ];
}

export type OrganizeTarget = { kind: 'existing'; path: string } | { kind: 'new'; name: string };

/**
 * The model's assignments, validated: known bookmark numbers (each once), existing paths
 * (case-insensitive) or "NEW: name" (at most 60 characters).
 */
export function parseOrganizeAnswer(
  text: string,
  count: number,
  collections: string[],
): { index: number; target: OrganizeTarget }[] {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end < start) return [];
  let json: unknown;
  try {
    json = JSON.parse(text.slice(start, end + 1));
  } catch {
    // Not JSON: no proposals.
    return [];
  }
  const assign = (json as { assign?: unknown }).assign;
  if (!Array.isArray(assign)) return [];
  const byKey = new Map(collections.map((path) => [path.toLowerCase(), path]));
  const seen = new Set<number>();
  const result: { index: number; target: OrganizeTarget }[] = [];
  for (const entry of assign) {
    const b = (entry as { b?: unknown }).b;
    const c = (entry as { c?: unknown }).c;
    if (typeof b !== 'number' || !Number.isInteger(b) || b < 1 || b > count || seen.has(b))
      continue;
    if (typeof c !== 'string') continue;
    const value = c.trim();
    const fresh = /^new:\s*(.+)$/i.exec(value);
    let target: OrganizeTarget | null = null;
    if (fresh?.[1]) {
      const name = fresh[1].replace(/[/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (name !== '') target = { kind: 'new', name };
    } else {
      const path = byKey.get(value.toLowerCase());
      if (path) target = { kind: 'existing', path };
    }
    if (!target) continue;
    seen.add(b);
    result.push({ index: b - 1, target });
  }
  return result;
}
