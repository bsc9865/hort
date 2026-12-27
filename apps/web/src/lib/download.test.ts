import { describe, expect, it } from 'vitest';
import { apiDownloadPath } from './download.js';

const page = 'hort://localhost/settings';

function link(href: string, download = true): HTMLAnchorElement {
  const anchor = document.createElement('a');
  anchor.setAttribute('href', href);
  if (download) anchor.setAttribute('download', '');
  return anchor;
}

describe('apiDownloadPath', () => {
  it('takes download links to the server, query included', () => {
    expect(apiDownloadPath(link('hort://localhost/api/export?format=json'), page)).toBe(
      '/api/export?format=json',
    );
  });

  it('reads links relative to the page', () => {
    expect(apiDownloadPath(link('/api/admin/backups/a.zip'), page)).toBe(
      '/api/admin/backups/a.zip',
    );
    expect(apiDownloadPath(link('/api/x', true), 'http://hort.localhost/settings')).toBe('/api/x');
  });

  it('leaves other links to the web view', () => {
    expect(apiDownloadPath(link('hort://localhost/api/export', false), page)).toBeNull();
    expect(apiDownloadPath(link('hort://localhost/library'), page)).toBeNull();
    expect(apiDownloadPath(link('https://example.com/api/file'), page)).toBeNull();
    expect(apiDownloadPath(link('blob:hort://localhost/1234'), page)).toBeNull();
  });
});
