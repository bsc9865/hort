import { describe, expect, it } from 'vitest';
import { precacheList, precacheVersion } from './service-worker-plugin.js';

describe('service worker precache', () => {
  it('lists the built shell and the public files the shell needs, without maps or itself', () => {
    expect(
      precacheList(
        ['index.html', 'assets/index-abc.js', 'assets/index-abc.js.map', 'assets/x-1.css', 'sw.js'],
        ['/favicon.svg', '/icons/icon-192.png', '/manifest.webmanifest', '/robots.txt'],
      ),
    ).toEqual([
      '/assets/index-abc.js',
      '/assets/x-1.css',
      '/favicon.svg',
      '/icons/icon-192.png',
      '/index.html',
      '/manifest.webmanifest',
    ]);
  });

  it('changes the version when any file changes', () => {
    const a = precacheVersion(['/index.html', '/assets/a-1.js']);
    expect(a).toMatch(/^[0-9a-f]{12}$/);
    expect(precacheVersion(['/index.html', '/assets/a-2.js'])).not.toBe(a);
    expect(precacheVersion(['/index.html', '/assets/a-1.js'])).toBe(a);
  });
});
