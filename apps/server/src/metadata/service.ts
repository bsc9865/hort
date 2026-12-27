import { normalizeUrl } from '@hort/shared';
import type { AssetStore } from '../assets/store.js';
import { sniffImageType } from '../assets/store.js';
import { decodeHtml, extractMetadata, type IconCandidate } from '../fetch/html.js';
import {
  FetchFailedError,
  UrlNotAllowedError,
  safeFetch,
  type SafeFetchOptions,
} from '../fetch/safe-fetch.js';

export interface FetchedMetadata {
  finalUrl: string;
  title: string | null;
  description: string | null;
  faviconAssetId: string | null;
  previewImageAssetId: string | null;
}

export interface MetadataServiceOptions {
  assets: AssetStore;
  isAllowedAddress?: (address: string) => boolean;
  cacheTtlMs?: number;
  timeoutMs?: number;
}

const HTML_MAX_BYTES = 2 * 1024 * 1024;
const FAVICON_MAX_BYTES = 256 * 1024;
const IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const MAX_ICON_ATTEMPTS = 4;
const CACHE_MAX_ENTRIES = 200;
const HTML_TYPES = new Set(['text/html', 'application/xhtml+xml']);

/**
 * Fetches a page's title, description, favicon and preview image (images are stored in the
 * asset store). Results are cached briefly, so the link preview and the background job that
 * follows on save share one fetch.
 */
export class MetadataService {
  private readonly cache = new Map<string, { expires: number; result: Promise<FetchedMetadata> }>();
  private readonly cacheTtlMs: number;

  constructor(private readonly options: MetadataServiceOptions) {
    this.cacheTtlMs = options.cacheTtlMs ?? 10 * 60 * 1000;
  }

  fetch(url: string, signal?: AbortSignal): Promise<FetchedMetadata> {
    const key = normalizeUrl(url);
    const now = Date.now();
    const cached = this.cache.get(key);
    if (cached && cached.expires > now) return cached.result;

    const result = this.load(url, signal);
    this.cache.set(key, { expires: now + this.cacheTtlMs, result });
    result.catch(() => {
      // Failures are not cached; the caller handles the rejection itself.
      this.cache.delete(key);
    });
    if (this.cache.size > CACHE_MAX_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    return result;
  }

  private fetchOptions(
    maxBytes: number,
    accept: string,
    signal?: AbortSignal,
    truncate = false,
  ): SafeFetchOptions {
    return {
      maxBytes,
      accept,
      truncate,
      ...(this.options.timeoutMs ? { timeoutMs: this.options.timeoutMs } : {}),
      ...(signal ? { signal } : {}),
      ...(this.options.isAllowedAddress ? { isAllowedAddress: this.options.isAllowedAddress } : {}),
    };
  }

  private async load(url: string, signal?: AbortSignal): Promise<FetchedMetadata> {
    const page = await safeFetch(
      url,
      // The head is what counts: big pages (YouTube channels, 2–3 MB) are read up to the limit.
      this.fetchOptions(
        HTML_MAX_BYTES,
        'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        signal,
        true,
      ),
    );

    if (!page.contentType || !HTML_TYPES.has(page.contentType)) {
      // Not a web page (PDF, image, …): no metadata, but an image can be its own preview.
      const imageType = sniffImageType(page.body);
      const favicon = await this.firstImage(
        [new URL('/favicon.ico', page.url).toString()],
        FAVICON_MAX_BYTES,
        signal,
      );
      return {
        finalUrl: page.url,
        title: null,
        description: null,
        faviconAssetId: favicon,
        previewImageAssetId:
          imageType && !page.truncated && page.body.length <= IMAGE_MAX_BYTES
            ? this.options.assets.save(page.body, imageType).id
            : null,
      };
    }

    const meta = extractMetadata(decodeHtml(page.body, page.headers['content-type']), page.url);
    const [favicon, preview] = await Promise.all([
      this.firstImage(iconUrls(meta.icons), FAVICON_MAX_BYTES, signal),
      meta.imageUrl
        ? this.firstImage([meta.imageUrl], IMAGE_MAX_BYTES, signal)
        : Promise.resolve(null),
    ]);
    return {
      finalUrl: page.url,
      title: meta.title,
      description: meta.description,
      faviconAssetId: favicon,
      previewImageAssetId: preview,
    };
  }

  /** Downloads candidates in order and stores the first valid image; returns its asset id. */
  private async firstImage(
    urls: string[],
    maxBytes: number,
    signal?: AbortSignal,
  ): Promise<string | null> {
    for (const url of urls) {
      try {
        const res = await safeFetch(url, this.fetchOptions(maxBytes, 'image/*,*/*;q=0.5', signal));
        const type = sniffImageType(res.body);
        if (type) return this.options.assets.save(res.body, type).id;
      } catch (error) {
        // Missing or blocked images are normal; try the next candidate. Anything else is a bug.
        if (!(error instanceof FetchFailedError) && !(error instanceof UrlNotAllowedError))
          throw error;
      }
    }
    return null;
  }
}

function iconUrls(icons: IconCandidate[]): string[] {
  return [...new Set(icons.map((icon) => icon.url))].slice(0, MAX_ICON_ATTEMPTS);
}
