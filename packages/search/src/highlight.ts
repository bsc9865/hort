/** Markers the server puts around matches (control characters never occur in titles). */
export const HIGHLIGHT_START = '\u0002';
export const HIGHLIGHT_END = '\u0003';

export interface HighlightPart {
  text: string;
  match: boolean;
}

/** Splits marked text into plain and matched parts – rendered as text, never as HTML. */
export function splitHighlight(value: string): HighlightPart[] {
  const parts: HighlightPart[] = [];
  let match = false;
  let current = '';
  for (const char of value) {
    if (char === HIGHLIGHT_START || char === HIGHLIGHT_END) {
      if (current) parts.push({ text: current, match });
      current = '';
      match = char === HIGHLIGHT_START;
    } else {
      current += char;
    }
  }
  if (current) parts.push({ text: current, match });
  return parts;
}
