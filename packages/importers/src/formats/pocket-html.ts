import { Parser } from 'htmlparser2';
import { parseTags } from '../netscape.js';
import { ImportBuilder, parseDate } from './common.js';

/** The classic Pocket export (ril_export.html): <h1>Unread</h1><ul><li><a …>, then "Read Archive". */
export function looksLikePocketHtml(html: string): boolean {
  return /<h1>\s*(Unread|Read Archive)\s*<\/h1>/i.test(html) && /time_added=/i.test(html);
}

export function parsePocketHtml(html: string) {
  const builder = new ImportBuilder();
  let section = '';
  let inHeading = false;
  let link: Record<string, string> | null = null;
  let text = '';
  const parser = new Parser(
    {
      onopentag(name, attrs) {
        if (name === 'h1') {
          inHeading = true;
          section = '';
        } else if (name === 'a') {
          link = attrs;
          text = '';
        }
      },
      ontext(chunk) {
        if (inHeading) section += chunk;
        else if (link) text += chunk;
      },
      onclosetag(name) {
        if (name === 'h1') inHeading = false;
        else if (name === 'a' && link) {
          builder.add({
            url: link.href,
            title: text,
            tags: parseTags(link.tags),
            addedAt: parseDate(link.time_added),
            readState: /archive/i.test(section) ? 'read' : null,
          });
          link = null;
        }
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true },
  );
  parser.write(html);
  parser.end();
  return builder.result();
}
