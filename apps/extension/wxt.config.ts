import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'wxt';

/**
 * E2E builds only (see e2e/19-extension.spec.ts): grant access to the test server at install,
 * because automated browsers cannot answer the permission prompt. Never set for releases.
 */
const e2eOrigin = process.env.HORT_E2E_ORIGIN;
/** The same port-free pattern the options page asks for (lib/settings.ts `originPattern`). */
const e2eHost = e2eOrigin
  ? `${new URL(e2eOrigin).protocol}//${new URL(e2eOrigin).hostname}/*`
  : undefined;

/**
 * Variant "Hort – cockpit new tab" (ADR 0031): the same extension plus the new-tab page. A new-tab
 * override cannot be optional, so it ships as its own extension; users install one of the two.
 */
const newTab = process.env.HORT_NEWTAB === '1';
const variant = newTab ? '-newtab' : '';

// https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  // Manifest V3 for every browser (Firefox would default to V2).
  manifestVersion: 3,
  outDir: e2eOrigin ? `.output/e2e${variant}` : `.output${newTab ? '/newtab' : ''}`,
  // The plain variant leaves the new-tab entrypoint out.
  ...(newTab
    ? {}
    : { filterEntrypoints: ['popup', 'options', 'background', 'quickfind', 'highlighter'] }),
  zip: {
    artifactTemplate: `hort-extension${variant}-{{version}}-{{browser}}.zip`,
    sourcesTemplate: 'hort-extension-{{version}}-sources.zip',
    // The sources for Mozilla's review (docs/store-listing.md) must build on their own: the
    // extension plus the workspace packages it uses and the lockfile – an allowlist, so nothing
    // else of the repository (or of a working copy) ends up in the archive.
    sourcesRoot: fileURLToPath(new URL('../..', import.meta.url)),
    includeSources: [
      'package.json',
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      'tsconfig.base.json',
      'LICENSE',
      'apps/extension/**',
      'packages/shared/**',
      'packages/i18n/**',
    ],
    excludeSources: ['**/dist/**', '**/.output/**', '**/.wxt/**', '**/*.tsbuildinfo'],
  },
  // Explicit imports everywhere: plain TypeScript, no generated globals needed for typecheck.
  imports: false,
  vite: () => ({
    plugins: [react(), tailwindcss()],
    // Resolve workspace packages to their TypeScript sources (see "source" export condition).
    resolve: { conditions: ['source', ...defaultClientConditions] },
  }),
  manifest: ({ browser }) => ({
    name: newTab ? 'Hort – cockpit new tab' : 'Hort',
    description: newTab
      ? 'Your Hort cockpit as the new-tab page, and save pages to your self-hosted bookmark manager.'
      : 'Save the current page to your Hort, the self-hosted bookmark manager.',
    // activeTab: address and title of the current tab, only when you open the popup.
    // tabs (optional): addresses of all tabs, asked for on first use of "Save all tabs".
    // bookmarks (optional): asked for when the browser sync is turned on (ADR 0070).
    // alarms: the periodic browser sync, without a permission warning.
    // scripting: the highlighter, injected into the current tab only on a click (activeTab).
    permissions: [
      'activeTab',
      'storage',
      'alarms',
      'scripting',
      ...(e2eOrigin ? ['tabs', 'bookmarks'] : []),
    ],
    // Safari has no bookmarks API (ADR 0099).
    optional_permissions: e2eOrigin ? [] : browser === 'safari' ? ['tabs'] : ['tabs', 'bookmarks'],
    // Access to your Hort server only, requested at runtime for exactly its address.
    optional_host_permissions: ['http://*/*', 'https://*/*'],
    // E2E: also the fixture site, where the highlighter is tested (ADR 0071).
    ...(e2eHost ? { host_permissions: [e2eHost, 'http://127.0.0.1:4174/*'] } : {}),
    commands: {
      _execute_action: {
        suggested_key: { default: 'Alt+Shift+S' },
        description: 'Save the current page',
      },
      // Quick find in a small window (ADR 0046); changeable in the browser's shortcut settings.
      'quick-find': {
        suggested_key: { default: 'Alt+Shift+F' },
        description: 'Find a bookmark',
      },
    },
    // Type "hort", a space or Tab, then words: matching bookmarks appear as suggestions
    // (not in Safari, which has no address-bar keywords).
    ...(browser === 'safari' ? {} : { omnibox: { keyword: 'hort' } }),
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: newTab ? 'newtab@hort.invalid' : 'extension@hort.invalid',
              strict_min_version: '140.0',
              // Talks only to the user's own server; nothing goes to developers or third parties.
              data_collection_permissions: { required: ['none'] },
            },
          },
        }
      : {}),
  }),
});
