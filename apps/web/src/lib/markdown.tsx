import type { ReactNode } from 'react';

/**
 * A small, safe Markdown renderer for notes. It produces React elements only – raw HTML in the
 * text is shown as text, never interpreted – and links are limited to http(s) and mailto.
 *
 * Supported: paragraphs, line breaks, headings (#–######), blockquotes (>), unordered (-, *, +)
 * and ordered (1.) lists, fenced code blocks (```), horizontal rules, inline `code`, **bold**,
 * *italic* / _italic_, ~~strikethrough~~, [text](url) and bare http(s) URLs.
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

const link = (href: string, children: ReactNode, key: string) => (
  <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="underline">
    {children}
  </a>
);

// Order matters: code first (its content is literal), then links, then emphasis.
const INLINE_RULES: InlineRule[] = [
  {
    pattern: /`([^`\n]+)`/,
    render: (m, key) => (
      <code key={key} className="rounded bg-bg px-1 font-mono text-[0.9em]">
        {m[1]}
      </code>
    ),
  },
  {
    pattern: /\[([^\]\n]+)\]\(([^)\s]+)\)/,
    render: (m, key) => {
      const href = safeHref(m[2] ?? '');
      const label = renderInline(m[1] ?? '', `${key}l`);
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
    render: (m, key) => <strong key={key}>{renderInline(m[1] ?? m[2] ?? '', `${key}b`)}</strong>,
  },
  {
    pattern: /~~([^~\n]+)~~/,
    render: (m, key) => <del key={key}>{renderInline(m[1] ?? '', `${key}s`)}</del>,
  },
  {
    pattern: /\*([^*\n]+)\*|\b_([^_\n]+)_\b/,
    render: (m, key) => <em key={key}>{renderInline(m[1] ?? m[2] ?? '', `${key}i`)}</em>,
  },
];

/** Inline formatting of one line: the earliest match wins, the rest is processed recursively. */
export function renderInline(text: string, keyPrefix = 'i'): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let n = 0;
  while (rest !== '') {
    let best: { match: RegExpExecArray; rule: InlineRule } | null = null;
    for (const rule of INLINE_RULES) {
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
function lines(textLines: string[], key: string): ReactNode[] {
  return textLines.flatMap((line, index) => [
    ...(index > 0 ? [<br key={`${key}br${String(index)}`} />] : []),
    ...renderInline(line, `${key}-${String(index)}-`),
  ]);
}

const LIST_ITEM = /^\s*([-*+]|\d{1,9}[.)])\s+(.*)$/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const FENCE = /^\s*```/;

/** Renders Markdown text into React nodes. */
export function renderMarkdown(source: string): ReactNode[] {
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
      // Rendered as bold text: notes live inside cards, real headings would break the outline.
      blocks.push(
        <p key={key()} className="font-semibold">
          {renderInline(heading[2] ?? '', `${key()}h`)}
        </p>,
      );
      i++;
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
          {renderMarkdown(quoted.join('\n'))}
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
        <li key={`${key()}li${String(index)}`}>{lines(itemLines, `${key()}li${String(index)}`)}</li>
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
    blocks.push(<p key={key()}>{lines(paragraph, key())}</p>);
  }
  return blocks;
}

/** A note rendered as Markdown. */
export function Markdown({ text, className = '' }: { text: string; className?: string }) {
  return (
    <div className={`flex flex-col gap-2 break-words ${className}`}>{renderMarkdown(text)}</div>
  );
}
