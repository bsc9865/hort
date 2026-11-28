import { createHash } from 'node:crypto';

/** Characters of a bookmark that go into its embedding (most models read ~512–8k tokens). */
export const EMBEDDING_TEXT_MAX = 4000;

export interface EmbeddingSource {
  title: string;
  description: string;
  url: string;
  tags: string[];
  note: string;
  /** Plain text of the archived page, if any. */
  content: string | null;
}

/** The text a bookmark is embedded by: what it is about, most telling parts first. */
export function embeddingText(source: EmbeddingSource): string {
  let host = '';
  try {
    host = new URL(source.url).hostname.replace(/^www\./, '');
  } catch {
    // Not a URL (notes): no host.
  }
  const parts = [
    source.title.trim(),
    source.description.trim(),
    source.tags.length > 0 ? `Tags: ${source.tags.join(', ')}` : '',
    host ? `Site: ${host}` : '',
    source.note.trim(),
    (source.content ?? '').replace(/\s+/g, ' ').trim(),
  ].filter(Boolean);
  return parts.join('\n').slice(0, EMBEDDING_TEXT_MAX);
}

/** Detects changed input without storing the text. */
export function textHash(model: string, text: string): string {
  return createHash('sha256').update(model).update('\0').update(text).digest('hex').slice(0, 32);
}
