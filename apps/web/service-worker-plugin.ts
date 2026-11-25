import { createHash } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin } from 'vite';

const SW_SOURCE = 'src/sw/sw.ts';
const SW_FILE = 'sw.js';

/** Public files worth having offline (the rest of public/ is not needed by the shell). */
const isShellPublicFile = (path: string) =>
  path === '/favicon.svg' ||
  path === '/theme-init.js' ||
  path === '/manifest.webmanifest' ||
  path.startsWith('/icons/');

function listFiles(dir: string, root = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory()
      ? listFiles(full, root)
      : [`/${relative(root, full).split(sep).join('/')}`];
  });
}

/** The URLs to precache: the built shell (no source maps) plus a few public files. */
export function precacheList(bundleFiles: string[], publicFiles: string[]): string[] {
  const built = bundleFiles
    .filter((file) => !file.endsWith('.map') && file !== SW_FILE)
    .map((file) => `/${file}`);
  return [...new Set([...built, ...publicFiles.filter(isShellPublicFile)])].sort();
}

/** Version of the cache: changes whenever any precached file name (content-hashed) changes. */
export function precacheVersion(list: string[]): string {
  return createHash('sha256').update(list.join('\n')).digest('hex').slice(0, 12);
}

/**
 * Builds src/sw/sw.ts as /sw.js (stable name, no hash) and fills in the precache list.
 * Build only: the dev server runs without a service worker.
 */
export function serviceWorker(): Plugin {
  let publicDir = '';
  return {
    name: 'hort-service-worker',
    apply: 'build',
    configResolved(config) {
      publicDir = config.publicDir;
    },
    buildStart() {
      this.emitFile({ type: 'chunk', id: SW_SOURCE, fileName: SW_FILE });
    },
    generateBundle: {
      // After Vite's HTML plugin, so index.html is part of the bundle.
      order: 'post',
      handler(_options, bundle) {
        const chunk = bundle[SW_FILE];
        if (chunk?.type !== 'chunk') this.error(`${SW_FILE} was not built`);
        const list = precacheList(Object.keys(bundle), publicDir ? listFiles(publicDir) : []);
        const code = chunk.code
          // Any quote style the minifier chose (it prefers template literals).
          .replace(/(["'`])__HORT_PRECACHE__\1/, JSON.stringify(JSON.stringify(list)))
          // Hex only, so it is safe wherever the minifier put it (string or template literal).
          .replaceAll('__HORT_VERSION__', precacheVersion(list));
        if (code.includes('__HORT_')) this.error('Service worker placeholders were not replaced');
        chunk.code = code;
      },
    },
  };
}
