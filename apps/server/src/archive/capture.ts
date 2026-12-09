import type { BrowserContext, Response } from 'playwright-core';
import type { ArchiveReason } from '@hort/shared';
import {
  PREPARE_SCRIPT,
  SNAPSHOT_MAX_BYTES,
  bodyText,
  extractReadable,
  inlineSnapshot,
  type ReadableArticle,
  type Resource,
} from './inline.js';

export const CAPTURE_TIMEOUT_MS = 60_000;
/** Loaded resources kept for inlining (more than fits, so the budget can pick). */
const RESOURCES_MAX_BYTES = 40 * 1024 * 1024;
const INLINED_TYPES = new Set(['stylesheet', 'image', 'font']);

export interface Captured {
  kind: 'captured';
  finalUrl: string;
  status: number;
  html: string;
  screenshot: Buffer;
  pdf: Buffer | null;
  readable: ReadableArticle | null;
  /** Searchable text (the article, or the whole page). */
  text: string;
}

export type CaptureResult =
  | Captured
  | { kind: 'noarchive'; finalUrl: string }
  | { kind: 'failed'; reason: ArchiveReason; httpStatus: number | null };

/** The page asks not to be archived (robots meta tag or X-Robots-Tag header). */
export function forbidsArchiving(robotsHeader: string | undefined, robotsMeta: string): boolean {
  return [robotsHeader ?? '', robotsMeta].some((value) => /\b(noarchive|none)\b/i.test(value));
}

/** Scrolls through the page once so lazy-loaded images load, then back to the top. */
const SCROLL_SCRIPT = `(async () => {
  const step = window.innerHeight;
  for (let i = 0; i < 12 && window.scrollY + step < document.body.scrollHeight; i++) {
    window.scrollBy(0, step);
    await new Promise((r) => setTimeout(r, 150));
  }
  window.scrollTo(0, 0);
})()`;

const ROBOTS_META_SCRIPT = `[...document.querySelectorAll('meta[name="robots" i], meta[name="googlebot" i]')].map((m) => m.content).join(',')`;

/**
 * Loads a page in the archiving browser and captures it (ADR 0032): single-file HTML,
 * first-screen screenshot, optional PDF and the reader view.
 */
export async function capturePage(
  context: BrowserContext,
  url: string,
  options: {
    pdf: boolean;
    lang: string;
    respectNoarchive: boolean;
    timeoutMs?: number;
    /**
     * The page as the person's browser showed it (ADR 0095): served instead of fetching the
     * address, so pages behind a login can be kept. Images and styles still load through the
     * SSRF proxy.
     */
    providedHtml?: string;
  },
): Promise<CaptureResult> {
  const timeout = options.timeoutMs ?? CAPTURE_TIMEOUT_MS;
  const page = await context.newPage();
  page.setDefaultTimeout(timeout);
  const provided = options.providedHtml;
  if (provided !== undefined) {
    let served = false;
    await page.route('**/*', async (route) => {
      const request = route.request();
      if (!served && request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        served = true;
        await route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: provided,
        });
      } else {
        await route.continue();
      }
    });
  }
  const resources = new Map<string, Resource>();
  const pending: Promise<void>[] = [];
  let resourceBytes = 0;
  page.on('response', (response: Response) => {
    if (!INLINED_TYPES.has(response.request().resourceType()) || !response.ok()) return;
    pending.push(
      response.body().then(
        (body) => {
          if (resourceBytes + body.length > RESOURCES_MAX_BYTES) return;
          resourceBytes += body.length;
          const mimeType = (response.headers()['content-type'] ?? 'application/octet-stream')
            .split(';')[0]
            ?.trim();
          resources.set(response.url(), { mimeType: mimeType ?? 'application/octet-stream', body });
        },
        () => undefined, // Body no longer available (redirect, aborted): not inlined.
      ),
    );
  });

  let response: Response | null;
  try {
    response = await page.goto(url, { waitUntil: 'load', timeout });
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    return {
      kind: 'failed',
      reason: name === 'TimeoutError' ? 'timeout' : 'network',
      httpStatus: null,
    };
  }
  if (!response) return { kind: 'failed', reason: 'network', httpStatus: null };
  const status = response.status();
  if (status >= 400) return { kind: 'failed', reason: 'http_error', httpStatus: status };
  const contentType = response.headers()['content-type'] ?? '';
  if (!/html/i.test(contentType)) return { kind: 'failed', reason: 'not_html', httpStatus: status };

  // Give late requests a moment, without waiting forever for chatty pages.
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
  const finalUrl = page.url();
  const robotsMeta = String(await page.evaluate(ROBOTS_META_SCRIPT).catch(() => ''));
  if (
    options.respectNoarchive &&
    forbidsArchiving(response.headers()['x-robots-tag'], robotsMeta)
  ) {
    return { kind: 'noarchive', finalUrl };
  }

  await page.evaluate(SCROLL_SCRIPT).catch(() => undefined);
  await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => undefined);
  const screenshot = await page.screenshot({ type: 'jpeg', quality: 70 });
  const pdf = options.pdf
    ? await page.pdf({ format: 'A4', printBackground: true }).catch(() => null)
    : null;
  const original = await page.content();
  const prepared = String(await page.evaluate(PREPARE_SCRIPT));
  await Promise.allSettled(pending);
  if (Buffer.byteLength(prepared) > SNAPSHOT_MAX_BYTES) {
    return { kind: 'failed', reason: 'too_large', httpStatus: status };
  }

  const html = inlineSnapshot(prepared, finalUrl, resources);
  const readable = extractReadable(original, finalUrl, resources, options.lang);
  return {
    kind: 'captured',
    finalUrl,
    status,
    html,
    screenshot,
    pdf,
    readable,
    text: readable?.text ?? bodyText(original),
  };
}
