import { existsSync } from 'node:fs';
import { chromium, type Browser, type BrowserContext } from 'playwright-core';
import { USER_AGENT } from '../fetch/safe-fetch.js';
import type { SsrfProxy } from './proxy.js';

/** Where distributions install Chromium (the Docker image uses Debian's package). */
const CANDIDATES = [
  '/usr/bin/chromium-headless-shell',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/lib/chromium/chromium',
  '/usr/bin/google-chrome',
];

/** The browser to archive with: CHROMIUM_PATH, a system Chromium, or Playwright's download (dev). */
export function findChromium(configured: string | undefined): string | null {
  if (configured) return existsSync(configured) ? configured : null;
  for (const candidate of CANDIDATES) if (existsSync(candidate)) return candidate;
  try {
    const bundled = chromium.executablePath();
    return existsSync(bundled) ? bundled : null;
  } catch {
    // playwright-core without a downloaded browser: archiving is unavailable.
    return null;
  }
}

export const VIEWPORT = { width: 1280, height: 800 };
const IDLE_CLOSE_MS = 2 * 60 * 1000;

/**
 * One headless Chromium, started on demand and closed after two idle minutes (it uses a lot of
 * memory). Captures run one at a time, each in a fresh context: no cookies, no logins, no
 * service workers. All traffic goes through the SSRF proxy.
 */
export class ArchiveBrowser {
  private browser: Promise<Browser> | null = null;
  private idleTimer: NodeJS.Timeout | undefined;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly executablePath: string,
    private readonly proxy: SsrfProxy,
  ) {}

  /** Runs `task` with a fresh browser context; tasks never overlap. */
  withContext<T>(task: (context: BrowserContext) => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      clearTimeout(this.idleTimer);
      const browser = await this.launch();
      const context = await browser.newContext({
        userAgent: USER_AGENT.replace('bookmark preview', 'archive'),
        viewport: VIEWPORT,
        serviceWorkers: 'block',
        acceptDownloads: false,
        locale: 'en-US',
      });
      try {
        return await task(context);
      } finally {
        await context.close().catch(() => undefined);
        this.idleTimer = setTimeout(() => {
          void this.close();
        }, IDLE_CLOSE_MS);
        this.idleTimer.unref();
      }
    });
    // Keep the chain alive after failures.
    this.queue = run.catch(() => undefined);
    return run;
  }

  private launch(): Promise<Browser> {
    if (this.browser) return this.browser;
    const starting = this.proxy.start().then((port) =>
      chromium.launch({
        executablePath: this.executablePath,
        headless: true,
        proxy: { server: `http://127.0.0.1:${String(port)}` },
        args: [
          // Also send localhost through the proxy, so the SSRF policy applies to it.
          '--proxy-bypass-list=<-loopback>',
          // Containers usually lack the user namespaces Chromium's sandbox needs; the container
          // and the proxy are the isolation boundary (ADR 0032).
          '--no-sandbox',
          '--disable-dev-shm-usage',
          '--disable-extensions',
          '--mute-audio',
          '--no-first-run',
        ],
      }),
    );
    starting.then(
      (browser) => {
        browser.on('disconnected', () => {
          this.browser = null;
        });
      },
      () => {
        this.browser = null;
      },
    );
    this.browser = starting;
    return starting;
  }

  /** Hosts the proxy refused since the last call (a capture failing on them was "blocked"). */
  takeBlocked(): Set<string> {
    return this.proxy.takeBlocked();
  }

  async close(): Promise<void> {
    clearTimeout(this.idleTimer);
    const current = this.browser;
    this.browser = null;
    if (current) await (await current.catch(() => null))?.close().catch(() => undefined);
    await this.proxy.stop();
  }
}
