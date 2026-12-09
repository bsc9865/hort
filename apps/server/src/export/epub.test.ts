import { describe, expect, it } from 'vitest';
import { epubText, isEpub } from '../uploads/epub-text.js';
import { readZip } from '@hort/importers';
import { buildEpub, toXhtml } from './epub.js';

const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

describe('EPUB export (ADR 0096)', () => {
  it('turns reader HTML into well-formed XHTML with embedded images as files', () => {
    const images: { file: string; mediaType: string; data: Buffer }[] = [];
    const xhtml = toXhtml(
      `<p onclick="x()">A &amp; B<br>next</p><img src="data:image/png;base64,${PIXEL}"><img src="https://x.example/a.png"><a href="https://x.example/" class="c">link</a>`,
      images,
    );
    expect(xhtml).toBe(
      '<p>A &amp; B<br/>next</p><img src="images/img1.png" alt=""/><a href="https://x.example/">link</a>',
    );
    expect(images).toHaveLength(1);
  });

  it('builds a valid book that Hort itself can read again', () => {
    const book = buildEpub({
      title: 'Reading list',
      lang: 'en',
      chapters: [
        { title: 'First', url: 'https://a.example/', byline: 'Ada', html: '<p>Quokka chapter</p>' },
        { title: 'Second', url: 'https://b.example/', byline: null, html: '<p>Wombat chapter</p>' },
      ],
    });
    expect(isEpub(book)).toBe(true);
    const names = readZip(book).map((entry) => entry.name);
    expect(names.slice(0, 3)).toEqual(['mimetype', 'META-INF/container.xml', 'OEBPS/content.opf']);
    expect(epubText(book)).toContain('Quokka chapter');
    expect(epubText(book).indexOf('Quokka')).toBeLessThan(epubText(book).indexOf('Wombat'));
  });
});
