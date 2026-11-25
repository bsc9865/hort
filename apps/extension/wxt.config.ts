import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'wxt';

/**
 * E2E builds only (see e2e/19-extension.spec.ts): grant access to the test server at install,
 * because automated browsers cannot answer the permission prompt. Never set for releases.
 */
const e2eOrigin = process.env.HORT_E2E_ORIGIN;

// https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  // Manifest V3 for every browser (Firefox would default to V2).
  manifestVersion: 3,
  ...(e2eOrigin ? { outDir: '.output/e2e' } : {}),
  zip: {
    artifactTemplate: 'hort-extension-{{version}}-{{browser}}.zip',
    sourcesTemplate: 'hort-extension-{{version}}-sources.zip',
  },
  // Explicit imports everywhere: plain TypeScript, no generated globals needed for typecheck.
  imports: false,
  vite: () => ({
    plugins: [react(), tailwindcss()],
    // Resolve workspace packages to their TypeScript sources (see "source" export condition).
    resolve: { conditions: ['source', ...defaultClientConditions] },
  }),
  manifest: ({ browser }) => ({
    name: 'Hort',
    description: 'Save the current page to your Hort, the self-hosted bookmark manager.',
    // activeTab: address and title of the current tab, only when you open the popup.
    permissions: ['activeTab', 'storage'],
    // Access to your Hort server only, requested at runtime for exactly its address.
    optional_host_permissions: ['http://*/*', 'https://*/*'],
    ...(e2eOrigin ? { host_permissions: [`${e2eOrigin}/*`] } : {}),
    commands: {
      _execute_action: {
        suggested_key: { default: 'Alt+Shift+S' },
        description: 'Save the current page',
      },
    },
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'extension@hort.invalid',
              strict_min_version: '140.0',
              // Talks only to the user's own server; nothing goes to developers or third parties.
              data_collection_permissions: { required: ['none'] },
            },
          },
        }
      : {}),
  }),
});
