import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig } from 'vite';
import { serviceWorker } from './service-worker-plugin.js';

export default defineConfig({
  plugins: [
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
      generatedRouteTree: 'src/routeTree.gen.ts',
    }),
    react(),
    tailwindcss(),
    serviceWorker(),
  ],
  // Resolve workspace packages to their TypeScript sources (see "source" export condition).
  resolve: { conditions: ['source', ...defaultClientConditions] },
  server: {
    port: 5173,
    // The API runs on :3000 (pnpm dev starts both). Host header stays localhost:5173,
    // so the server's origin check accepts requests from the dev server.
    proxy: { '/api': { target: 'http://localhost:3000' } },
  },
  build: { sourcemap: true },
});
