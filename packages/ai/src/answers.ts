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
