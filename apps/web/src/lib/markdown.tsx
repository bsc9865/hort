import type { ReactNode } from 'react';

/**
 * A small, safe Markdown renderer for notes. It produces React elements only – raw HTML in the
 * text is shown as text, never interpreted – and links are limited to http(s) and mailto.
 *
 * Supported: paragraphs, line breaks, headings (#–######), blockquotes (>), unordered (-, *, +)
 * and ordered (1.) lists, fenced code blocks (```), horizontal rules, inline `code`, **bold**,
 * *italic* / _italic_, ~~strikethrough~~, [text](url) and bare http(s) URLs. The in-app guides
 * (ADR 0104) also use tables, real headings, <kbd> and their own links (see {@link MarkdownOptions}).
 */

const SAFE_URL = /^(https?:\/\/|mailto:)/i;

function safeHref(url: string): string | null {
  const trimmed = url.trim();
  return SAFE_URL.test(trimmed) ? trimmed : null;
}

interface InlineRule {
  pattern: RegExp;
  render: (match: RegExpExecArray, key: string) => ReactNode;
}

/** Inline extras for trusted text (the guides); notes use none of them. */
export interface InlineOptions {
  /** Renders a [text](href) link; `null` leaves it as plain text. Without it: http(s) only. */
  link?: (href: string, label: ReactNode[], key: string) => ReactNode;
  /** `<kbd>Ctrl</kbd>` becomes a key cap (every other tag stays text). */
  kbd?: boolean;
}

export interface MarkdownOptions {
  inline?: InlineOptions;
  /** Real heading elements; without it headings are bold text (notes live inside cards). */
  heading?: (level: number, content: ReactNode[], key: string) => ReactNode;
  /** GitHub-style tables (`| a | b |` with a `| --- |` line below the header). */
  tables?: boolean;
  /** A single line break is a space, as on GitHub (notes keep it as a line break). */
  softBreaks?: boolean;
}

const link = (href: string, children: ReactNode, key: string) => (
  <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="underline">
    {children}
  </a>
);

// Order matters: code first (its content is literal), then links, then emphasis.
function inlineRules(options: InlineOptions): InlineRule[] {
  const inner = (text: string, key: string) => renderInline(text, key, options);
  return [
    {
      pattern: /`([^`\n]+)`/,
      render: (m, key) => (
        <code key={key} className="rounded bg-bg px-1 font-mono text-[0.9em]">
          {m[1]}
        </code>
      ),
    },
    ...(options.kbd
      ? [
          {
            pattern: /<kbd>([^<\n]+)<\/kbd>/,
            render: (m: RegExpExecArray, key: string) => (
              <kbd
                key={key}
                className="rounded border border-border bg-surface px-1.5 font-mono text-[0.85em]"
              >
                {m[1]}
              </kbd>
            ),
          },
        ]
      : []),
    {
      pattern: /\[([^\]\n]+)\]\(([^)\s]+)\)/,
      render: (m, key) => {
        const label = inner(m[1] ?? '', `${key}l`);
        if (options.link) return options.link(m[2] ?? '', label, key) ?? label;
        const href = safeHref(m[2] ?? '');
        // Unsafe targets (javascript:, data:, …) stay plain text.
        return href ? link(href, label, key) : m[0];
      },
    },
    {
      pattern: /\bhttps?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/,
      render: (m, key) => link(m[0], m[0], key),
    },
    {
      pattern: /\*\*([^*\n]+)\*\*|__([^_\n]+)__/,
      render: (m, key) => <strong key={key}>{inner(m[1] ?? m[2] ?? '', `${key}b`)}</strong>,
    },
    {
      pattern: /~~([^~\n]+)~~/,
      render: (m, key) => <del key={key}>{inner(m[1] ?? '', `${key}s`)}</del>,
    },
    {
      pattern: /\*([^*\n]+)\*|\b_([^_\n]+)_\b/,
      render: (m, key) => <em key={key}>{inner(m[1] ?? m[2] ?? '', `${key}i`)}</em>,
    },
  ];
}

/** Inline formatting of one line: the earliest match wins, the rest is processed recursively. */
export function renderInline(
  text: string,
  keyPrefix = 'i',
  options: InlineOptions = {},
): ReactNode[] {
  const rules = inlineRules(options);
  const out: ReactNode[] = [];
  let rest = text;
  let n = 0;
  while (rest !== '') {
    let best: { match: RegExpExecArray; rule: InlineRule } | null = null;
    for (const rule of rules) {
      const match = rule.pattern.exec(rest);
      if (match && (best === null || match.index < best.match.index)) best = { match, rule };
    }
    if (!best) {
      out.push(rest);
      break;
    }
    if (best.match.index > 0) out.push(rest.slice(0, best.match.index));
    out.push(best.rule.render(best.match, `${keyPrefix}${String(n++)}`));
    rest = rest.slice(best.match.index + best.match[0].length);
  }
  return out;
}

/** Lines of a paragraph with line breaks between them. */
function lines(
  textLines: string[],
  key: string,
  options: InlineOptions = {},
  softBreaks = false,
): ReactNode[] {
  if (softBreaks)
    return renderInline(textLines.map((line) => line.trim()).join(' '), `${key}-`, options);
  return textLines.flatMap((line, index) => [
    ...(index > 0 ? [<br key={`${key}br${String(index)}`} />] : []),
    ...renderInline(line, `${key}-${String(index)}-`, options),
  ]);
}

const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_DIVIDER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** The cells of a `| a | b |` row (escaped pipes stay in the cell). */
function cells(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

const LIST_ITEM = /^\s*([-*+]|\d{1,9}[.)])\s+(.*)$/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const FENCE = /^\s*```/;

/** Renders Markdown text into React nodes. */
export function renderMarkdown(source: string, options: MarkdownOptions = {}): ReactNode[] {
  const inline = options.inline ?? {};
  const input = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  const key = () => `b${String(blocks.length)}`;

  while (i < input.length) {
    const line = input[i] ?? '';
    if (line.trim() === '') {
      i++;
      continue;
    }

    if (FENCE.test(line)) {
      const code: string[] = [];
      i++;
      while (i < input.length && !FENCE.test(input[i] ?? '')) code.push(input[i++] ?? '');
      i++; // closing fence (or end of text)
      blocks.push(
        <pre key={key()} className="overflow-x-auto rounded bg-bg p-2 font-mono text-sm">
          <code>{code.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const content = renderInline(heading[2] ?? '', `${key()}h`, inline);
      blocks.push(
        options.heading ? (
          options.heading((heading[1] ?? '#').length, content, key())
        ) : (
          // Bold text: notes live inside cards, real headings would break the outline.
          <p key={key()} className="font-semibold">
            {content}
          </p>
        ),
      );
      i++;
      continue;
    }

    if (options.tables && TABLE_ROW.test(line) && TABLE_DIVIDER.test(input[i + 1] ?? '')) {
      const head = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < input.length && TABLE_ROW.test(input[i] ?? '')) rows.push(cells(input[i++] ?? ''));
      const k = key();
      blocks.push(
        <div key={k} className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                {head.map((cell, c) => (
                  <th
                    key={`${k}h${String(c)}`}
                    scope="col"
                    className="border-b border-border px-2 py-1.5 text-left font-semibold"
                  >
                    {renderInline(cell, `${k}h${String(c)}-`, inline)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={`${k}r${String(r)}`}>
                  {row.map((cell, c) => (
                    <td
                      key={`${k}r${String(r)}c${String(c)}`}
                      className="border-b border-border px-2 py-1.5 align-top"
                    >
                      {renderInline(cell, `${k}r${String(r)}c${String(c)}-`, inline)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (RULE.test(line)) {
      blocks.push(<hr key={key()} className="border-border" />);
      i++;
      continue;
    }

    if (line.trimStart().startsWith('>')) {
      const quoted: string[] = [];
      while (i < input.length && (input[i] ?? '').trimStart().startsWith('>')) {
        quoted.push((input[i] ?? '').trimStart().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push(
        <blockquote key={key()} className="border-l-4 border-border pl-3 text-muted">
          {renderMarkdown(quoted.join('\n'), options)}
        </blockquote>,
      );
      continue;
    }

    const item = LIST_ITEM.exec(line);
    if (item) {
      const ordered = /\d/.test(item[1] ?? '');
      const items: string[][] = [];
      while (i < input.length) {
        const current = input[i] ?? '';
        const next = LIST_ITEM.exec(current);
        if (next && /\d/.test(next[1] ?? '') === ordered) {
          items.push([next[2] ?? '']);
        } else if (current.trim() !== '' && /^\s+/.test(current) && items.length > 0) {
          items.at(-1)?.push(current.trim()); // continuation line
        } else {
          break;
        }
        i++;
      }
      const children = items.map((itemLines, index) => (
        <li key={`${key()}li${String(index)}`}>
          {lines(itemLines, `${key()}li${String(index)}`, inline, options.softBreaks)}
        </li>
      ));
      blocks.push(
        ordered ? (
          <ol key={key()} className="list-decimal pl-6">
            {children}
          </ol>
        ) : (
          <ul key={key()} className="list-disc pl-6">
            {children}
          </ul>
        ),
      );
      continue;
    }

    const paragraph: string[] = [];
    while (i < input.length) {
      const current = input[i] ?? '';
      if (
        current.trim() === '' ||
        FENCE.test(current) ||
        HEADING.test(current) ||
        current.trimStart().startsWith('>') ||
        (paragraph.length > 0 && LIST_ITEM.test(current))
      ) {
        break;
      }
      paragraph.push(current);
      i++;
    }
    blocks.push(<p key={key()}>{lines(paragraph, key(), inline, options.softBreaks)}</p>);
  }
  return blocks;
}

/** A note rendered as Markdown. */
export function Markdown({ text, className = '' }: { text: string; className?: string }) {
  return (
    <div className={`flex flex-col gap-2 break-words ${className}`}>{renderMarkdown(text)}</div>
  );
}
