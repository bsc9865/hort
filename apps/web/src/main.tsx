import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createRouter } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initI18n } from './i18n.js';
import { registerServiceWorker } from './lib/pwa.js';
import { applyTheme, watchSystemTheme } from './lib/theme.js';
import { routeTree } from './routeTree.gen.js';
import { applyAppearance } from './lib/appearance.js';
import { isDesktop } from './lib/desktop.js';
import '@fontsource-variable/inter';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/literata';
import './styles.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false },
    // Desktop app: changes are never held back by TanStack Query; those made while the server is
    // out of reach go to the app's own queue (lib/outbox.ts, ADR 0086).
    ...(isDesktop ? { mutations: { networkMode: 'always' as const } } : {}),
  },
});

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: 'intent',
  scrollRestoration: true,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

applyTheme();
applyAppearance();
watchSystemTheme();
// Production only: the dev server has no service worker (and must never cache dev modules).
// The desktop app has its own cache instead (ADR 0083).
if (import.meta.env.PROD && !isDesktop) registerServiceWorker();
await initI18n();
if (isDesktop) {
  const { connectDesktop, restoreDesktopCache } = await import('./lib/desktop-start.js');
  await restoreDesktopCache(queryClient);
  connectDesktop(queryClient, router);
}

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Missing #root element');

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
