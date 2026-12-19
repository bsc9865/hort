import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { renderMarkdown, type MarkdownOptions } from '../lib/markdown.js';
import type { GuideKind, GuideLang, GuideSection } from './guide.js';
import { docsOnGithub } from './sources.js';

/** Where the help page shows a guide: which one, in which language, at which section. */
export interface HelpPlace {
  doc: GuideKind;
  lang: GuideLang;
  section?: string;
}

export type GuideTarget = { help: HelpPlace } | { url: string } | null;

const GUIDE_FILE = /^(?:\.\/)?(user|admin)-guide(\.de)?\.md(?:#(.+))?$/;

/**
 * Where a link in a guide leads: another place in the guides stays in the app (the admin guide
 * only for administrators), other documents open on GitHub, web addresses in the browser.
 */
export function resolveGuideLink(
  href: string,
  here: { doc: GuideKind; lang: GuideLang },
  isAdmin: boolean,
): GuideTarget {
  const target = href.trim();
  if (target.startsWith('#')) return { help: { ...here, section: decodeURI(target.slice(1)) } };
  const guide = GUIDE_FILE.exec(target);
  if (guide) {
    const doc = guide[1] === 'admin' ? 'admin' : 'user';
    if (doc === 'admin' && !isAdmin) return { url: docsOnGithub(target) };
    return {
      help: {
        doc,
        lang: guide[2] ? 'de' : 'en',
        ...(guide[3] ? { section: decodeURI(guide[3]) } : {}),
      },
    };
  }
  if (/^(https?:\/\/|mailto:)/i.test(target)) return { url: target };
  if (/^[\w./-]+(#[\w%-]+)?$/.test(target) && !target.includes('..')) {
    return { url: docsOnGithub(target) };
  }
  return null;
}

/** The anchor id of a section in the page (prefixed, so it cannot clash with the app's ids). */
export const sectionAnchor = (id: string) => `help-${id}`;

export function GuideContent({
  sections,
  intro,
  doc,
  lang,
  isAdmin,
  onNavigate,
  headingOffset = 0,
}: {
  sections: GuideSection[];
  intro?: string;
  doc: GuideKind;
  lang: GuideLang;
  isAdmin: boolean;
  /** Called when a link inside the guides is followed (the side panel closes itself). */
  onNavigate?: () => void;
  /** Shifts heading levels down (the side panel has its own title). */
  headingOffset?: number;
}) {
  const options: MarkdownOptions = {
    tables: true,
    softBreaks: true,
    heading: (level, content, key) => heading(Math.min(6, level + headingOffset), content, key),
    inline: {
      kbd: true,
      link: (href, label, key) => {
        const target = resolveGuideLink(href, { doc, lang }, isAdmin);
        if (!target) return null;
        if ('url' in target) {
          return (
            <a
              key={key}
              href={target.url}
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              {label}
            </a>
          );
        }
        return (
          <Link
            key={key}
            to="/help"
            search={target.help}
            className="underline"
            onClick={() => {
              onNavigate?.();
            }}
          >
            {label}
          </Link>
        );
      },
    },
  };
  return (
    <div className="flex flex-col gap-3 leading-relaxed break-words [&_li]:my-0.5">
      {intro ? renderMarkdown(intro, options) : null}
      {sections.map((section) => (
        <section
          key={section.id}
          id={sectionAnchor(section.id)}
          className="flex scroll-mt-24 flex-col gap-3"
        >
          {heading(Math.min(6, section.level + headingOffset), section.title, `${section.id}h`)}
          {renderMarkdown(section.body, options)}
        </section>
      ))}
    </div>
  );
}

function heading(level: number, content: ReactNode, key: string): ReactNode {
  const className = [
    '',
    'text-2xl font-semibold',
    'mt-4 text-xl font-semibold',
    'mt-2 text-lg font-semibold',
    'font-semibold',
    'font-semibold',
    'font-semibold',
  ][level];
  switch (level) {
    case 1:
      return (
        <h1 key={key} className={className}>
          {content}
        </h1>
      );
    case 2:
      return (
        <h2 key={key} className={className}>
          {content}
        </h2>
      );
    case 3:
      return (
        <h3 key={key} className={className}>
          {content}
        </h3>
      );
    case 4:
      return (
        <h4 key={key} className={className}>
          {content}
        </h4>
      );
    case 5:
      return (
        <h5 key={key} className={className}>
          {content}
        </h5>
      );
    default:
      return (
        <h6 key={key} className={className}>
          {content}
        </h6>
      );
  }
}
