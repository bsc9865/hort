import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assets, openDatabase, runMigrations, type DatabaseHandle } from '@hort/db';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ICO, PNG_1X1, SVG } from '../test/images.js';
import { AssetStore, assetUrl, sniffImageType } from './store.js';

describe('sniffImageType', () => {
  it.each([
    [PNG_1X1, 'image/png'],
    [Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]), 'image/jpeg'],
    [Buffer.from('GIF89a......'), 'image/gif'],
    [Buffer.from('RIFF\0\0\0\0WEBPVP8 '), 'image/webp'],
    [ICO, 'image/x-icon'],
    [Buffer.from('\0\0\0\x1cftypavif\0\0\0\0'), 'image/avif'],
    [SVG, 'image/svg+xml'],
    [Buffer.from('<!-- c --><!DOCTYPE svg><svg viewBox="0 0 1 1"></svg>'), 'image/svg+xml'],
  ])('detects %#', (data, type) => {
    expect(sniffImageType(data)).toBe(type);
  });

  it.each([
    Buffer.from('<!doctype html><html><svg></svg></html>'),
    Buffer.from('{"json": true}'),
    Buffer.alloc(0),
  ])('rejects non-images %#', (data) => {
    expect(sniffImageType(data)).toBeNull();
  });
});

describe('AssetStore', () => {
  let handle: DatabaseHandle;
  let dir: string;
  beforeEach(() => {
    handle = openDatabase(':memory:');
    runMigrations(handle.db);
    dir = mkdtempSync(join(tmpdir(), 'hort-assets-'));
  });
  afterEach(() => {
    handle.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('stores content-addressed files once', () => {
    const store = new AssetStore(handle.db, dir);
    const a = store.save(PNG_1X1, 'image/png');
    const b = store.save(Buffer.from(PNG_1X1), 'image/png');
    expect(a.id).toMatch(/^[0-9a-f]{64}$/);
    expect(b.id).toBe(a.id);
    expect(readFileSync(store.path(a.id))).toEqual(PNG_1X1);
    expect(store.path(a.id)).toContain(join(dir, a.id.slice(0, 2)));
    expect(handle.db.select().from(assets).all()).toHaveLength(1);
    expect(store.get(a.id)).toMatchObject({ mimeType: 'image/png', size: PNG_1X1.length });
  });

  it('builds same-origin URLs', () => {
    expect(assetUrl('abc')).toBe('/api/assets/abc');
    expect(assetUrl(null)).toBeNull();
  });
});
