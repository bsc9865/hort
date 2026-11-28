import { resources } from '@hort/i18n';
import type { Bookmark, Rediscover, Locale } from '@hort/shared';
import type { OutgoingMail } from './mailer.js';

type Labels = (typeof resources)['en']['translation']['mailText'];

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** "{{name}}" placeholders, like i18next (the server has no i18next instance). */
function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(values[key] ?? ''));
}

function labels(locale: Locale): Labels {
  return resources[locale].translation.mailText;
}

function layout(title: string, bodyHtml: string, footer: string): string {
  return `<!doctype html><html><body style="font-family:system-ui,sans-serif;line-height:1.5;color:#1c1917;max-width:36rem;margin:0 auto;padding:1rem">
<h1 style="font-size:1.25rem">${escapeHtml(title)}</h1>
${bodyHtml}
<p style="color:#57534e;font-size:.85rem;margin-top:2rem">${escapeHtml(footer)}</p>
</body></html>`;
}

export function resetMail(to: string, link: string, locale: Locale): OutgoingMail {
  const l = labels(locale);
  return {
    to,
    subject: l.resetSubject,
    text: `${l.resetIntro}\n\n${link}\n\n${l.resetIgnore}`,
    html: layout(
      l.resetSubject,
      `<p>${escapeHtml(l.resetIntro)}</p><p><a href="${escapeHtml(link)}">${escapeHtml(l.resetButton)}</a></p><p>${escapeHtml(l.resetIgnore)}</p>`,
      l.footer,
    ),
  };
}

export function testMail(to: string, locale: Locale): OutgoingMail {
  const l = labels(locale);
  return {
    to,
    subject: l.testSubject,
    text: l.testBody,
    html: layout(l.testSubject, `<p>${escapeHtml(l.testBody)}</p>`, l.footer),
  };
}

/** Whether a digest has anything to say (empty ones are not sent). */
export function digestHasContent(data: Rediscover, weekly: boolean): boolean {
  return (
    data.due.length > 0 ||
    data.changed.length > 0 ||
    (weekly && (data.onThisDay.length > 0 || data.week.saved > 0))
  );
}

/**
 * The reminder/changes digest (ADR 0065). `origin` (PUBLIC_URL) makes the links absolute; without
 * it the mail names the bookmarks only.
 */
export function digestMail(
  to: string,
  data: Rediscover,
  options: { locale: Locale; weekly: boolean; origin: string | undefined },
): OutgoingMail {
  const l = labels(options.locale);
  const sections: { title: string; items: Bookmark[]; note?: (b: Bookmark) => string }[] = [
    { title: l.digestDue, items: data.due.slice(0, 10) },
    { title: l.digestChanged, items: data.changed.slice(0, 10) },
    ...(options.weekly ? [{ title: l.digestOnThisDay, items: data.onThisDay.slice(0, 5) }] : []),
  ].filter((section) => section.items.length > 0);
  const link = (b: Bookmark) => (/^https?:\/\//.test(b.url) ? b.url : null);
  const name = (b: Bookmark) => b.title || b.url;
  const week = fill(l.digestWeek, { saved: data.week.saved, opened: data.week.opened });
  const open = options.origin ? `${options.origin}/rediscover` : null;
  const text = [
    ...sections.flatMap((section) => [
      section.title,
      ...section.items.map((b) => `- ${name(b)}${link(b) ? ` <${link(b) ?? ''}>` : ''}`),
      '',
    ]),
    ...(options.weekly ? [week, ''] : []),
    ...(open ? [`${l.digestOpen}: ${open}`] : []),
  ].join('\n');
  const html = layout(
    options.weekly ? l.digestSubjectWeekly : l.digestSubjectDaily,
    [
      ...sections.map(
        (section) =>
          `<h2 style="font-size:1rem">${escapeHtml(section.title)}</h2><ul>${section.items
            .map((b) => {
              const href = link(b);
              return `<li>${href ? `<a href="${escapeHtml(href)}">${escapeHtml(name(b))}</a>` : escapeHtml(name(b))}</li>`;
            })
            .join('')}</ul>`,
      ),
      ...(options.weekly ? [`<p>${escapeHtml(week)}</p>`] : []),
      ...(open ? [`<p><a href="${escapeHtml(open)}">${escapeHtml(l.digestOpen)}</a></p>`] : []),
    ].join('\n'),
    l.digestFooter,
  );
  return {
    to,
    subject: options.weekly ? l.digestSubjectWeekly : l.digestSubjectDaily,
    text,
    html,
  };
}
