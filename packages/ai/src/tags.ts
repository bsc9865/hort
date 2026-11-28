import { TAG_NAME_MAX, tagKey } from '@hort/shared';
import { z } from 'zod';
import type { ChatMessage } from './provider.js';

/** Most tags suggested for one bookmark. */
export const TAG_SUGGESTIONS_MAX = 5;
/** Existing tags shown to the model, most used first (keeps the prompt small). */
export const PROMPT_TAGS_MAX = 150;
const CONTENT_MAX = 2500;

export interface TagPromptSource {
  title: string;
  description: string;
  url: string;
  note: string;
  /** Plain text of the archived page, if any. */
  content: string | null;
  /** Tags the bookmark already has (not suggested again). */
  tags: string[];
}

/**
 * Asks the chat model for tags (ADR 0048). The person's existing tags come first, so the model
 * reuses their vocabulary instead of inventing near-duplicates.
 */
export function tagPrompt(source: TagPromptSource, vocabulary: string[]): ChatMessage[] {
  const known = vocabulary.slice(0, PROMPT_TAGS_MAX);
  const content = (source.content ?? '').replace(/\s+/g, ' ').trim().slice(0, CONTENT_MAX);
  const page = [
    `Title: ${source.title.trim()}`,
    `URL: ${source.url}`,
    source.description.trim() ? `Description: ${source.description.trim()}` : '',
    source.note.trim() ? `Note: ${source.note.trim().slice(0, 1000)}` : '',
    source.tags.length > 0 ? `Already tagged: ${source.tags.join(', ')}` : '',
    content ? `Page text: ${content}` : '',
  ].filter(Boolean);
  return [
    {
      role: 'system',
      content: [
        'You suggest tags for bookmarks in a personal bookmark manager.',
        `Suggest 1 to ${String(TAG_SUGGESTIONS_MAX)} short tags (one or two words each) that describe what the page is about.`,
        'Prefer tags from the list of existing tags when they fit; only invent a new tag when none fits.',
        'Write new tags in lower case and in the language of the existing tags, else in the language of the page.',
        'Do not repeat tags the bookmark already has.',
        'Answer with JSON only, like {"tags": ["recipes", "baking"]}.',
      ].join(' '),
    },
    {
      role: 'user',
      content: [
        known.length > 0 ? `Existing tags: ${known.join(', ')}` : 'There are no existing tags yet.',
        '',
        ...page,
      ].join('\n'),
    },
  ];
}

const answerSchema = z.union([
  z.object({ tags: z.array(z.unknown()) }).transform((value) => value.tags),
  z.array(z.unknown()),
]);

/** Pulls the JSON out of an answer that may be wrapped in a code fence or prose. */
function jsonPart(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)?.[1] ?? text;
  const start = fenced.search(/[[{]/);
  const end = Math.max(fenced.lastIndexOf('}'), fenced.lastIndexOf(']'));
  if (start === -1 || end < start) return null;
  try {
    return JSON.parse(fenced.slice(start, end + 1));
  } catch {
    // Not JSON after all: the caller treats it as "no suggestions".
    return null;
  }
}

/**
 * The model's tags, cleaned up: strings only, `#` and quotes stripped, spelled like an existing
 * tag when they match one, without tags the bookmark has, at most TAG_SUGGESTIONS_MAX.
 */
export function parseTagAnswer(
  text: string,
  options: { vocabulary: string[]; exclude: string[] },
): string[] {
  const parsed = answerSchema.safeParse(jsonPart(text));
  if (!parsed.success) return [];
  const spelling = new Map(options.vocabulary.map((name) => [tagKey(name), name]));
  const seen = new Set(options.exclude.map(tagKey));
  const result: string[] = [];
  for (const raw of parsed.data) {
    if (typeof raw !== 'string') continue;
    const cleaned = raw
      .replace(/^[\s#"'`]+|[\s"'`.,;]+$/g, '')
      .replace(/\s+/g, ' ')
      .slice(0, TAG_NAME_MAX);
    const key = tagKey(cleaned);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    result.push(spelling.get(key) ?? cleaned);
    if (result.length === TAG_SUGGESTIONS_MAX) break;
  }
  return result;
}
