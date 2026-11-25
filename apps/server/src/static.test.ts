import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestApp, expectApiError } from './test/harness.js';

const webDir = mkdtempSync(join(tmpdir(), 'hort-web-'));
mkdirSync(join(webDir, 'assets'));
writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>Hort</title>');
writeFileSync(join(webDir, 'assets', 'app-abc123.js'), 'console.log(1)');
writeFileSync(join(webDir, 'favicon.svg'), '<svg/>');
writeFileSync(join(webDir, 'sw.js'), 'self.addEventListener("fetch", () => {})');
writeFileSync(join(webDir, 'manifest.webmanifest'), '{"name":"Hort"}');
afterAll(() => {
  rmSync(webDir, { recursive: true, force: true });
});

describe('web app serving', () => {
  const { app } = createTestApp({ WEB_DIR: webDir });

  it('serves index.html for the root and client-side routes', async () => {
    for (const path of ['/', '/library', '/settings/deep/link']) {
      const res = await app.request(path);
      expect(res.status, path).toBe(200);
      expect(await res.text()).toContain('<title>Hort</title>');
      expect(res.headers.get('cache-control')).toBe('no-cache');
    }
  });

  it('caches hashed assets forever', async () => {
    const res = await app.request('/assets/app-abc123.js');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('immutable');
  });

  it('serves other public files', async () => {
    expect((await app.request('/favicon.svg')).status).toBe(200);
  });

  it('always revalidates the service worker and manifest (PWA updates)', async () => {
    const sw = await app.request('/sw.js');
    expect(sw.status).toBe(200);
    expect(sw.headers.get('cache-control')).toBe('no-cache');
    expect(sw.headers.get('content-type')).toContain('javascript');
    const manifest = await app.request('/manifest.webmanifest');
    expect(manifest.headers.get('cache-control')).toBe('no-cache');
    expect(manifest.headers.get('content-type')).toContain('application/manifest+json');
  });

  it('keeps public share pages out of search engines', async () => {
    const res = await app.request('/s/abcdefghijklmnopqrstuvwxyz');
    expect(res.status).toBe(200);
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('returns 404 instead of HTML for missing assets', async () => {
    expect((await app.request('/assets/missing-123.js')).status).toBe(404);
  });

  it('does not answer non-GET requests with the web app', async () => {
    expect((await app.request('/library', { method: 'POST' })).status).toBe(404);
  });

  it('keeps JSON 404s for unknown API routes', async () => {
    await expectApiError(await app.request('/api/does-not-exist'), 404, 'NOT_FOUND');
  });

  it('sends a strict Content-Security-Policy without third-party sources', async () => {
    const csp = (await app.request('/')).headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toMatch(/https?:/);
  });

  it('does not mount anything when no build exists', async () => {
    const { app: bare } = createTestApp({ WEB_DIR: join(webDir, 'missing') });
    expect((await bare.request('/')).status).toBe(404);
  });
});
