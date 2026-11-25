import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assets, eq, type AssetRow, type Db } from '@hort/db';

/** Image formats Hort stores, detected from the bytes (never trusting Content-Type). */
export function sniffImageType(data: Buffer): string | null {
  const ascii = (start: number, end: number) => data.subarray(start, end).toString('latin1');
  if (data.length >= 8 && data.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff)
    return 'image/jpeg';
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (data.length >= 4 && data.readUInt32BE(0) === 0x00000100) return 'image/x-icon';
  if (ascii(4, 8) === 'ftyp' && /^avi[fs]$/.test(ascii(8, 12))) return 'image/avif';
  // SVG: text whose first element is <svg> (after BOM, XML declaration, comments, doctype).
  const text = data
    .subarray(0, 2048)
    .toString('utf8')
    .replace(/^\uFEFF/, '');
  const stripped = text
    .replace(/<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>/gi, '')
    .trimStart();
  if (/^<svg[\s>]/i.test(stripped)) return 'image/svg+xml';
  return null;
}

/**
 * Content-addressed file store under DATA_DIR/assets (id = SHA-256 of the content,
 * files sharded by the first two hex characters). Identical files are stored once.
 */
export class AssetStore {
  constructor(
    private readonly db: Db,
    private readonly dir: string,
  ) {}

  path(id: string): string {
    return join(this.dir, id.slice(0, 2), id);
  }

  save(data: Buffer, mimeType: string): AssetRow {
    const id = createHash('sha256').update(data).digest('hex');
    const file = this.path(id);
    if (!existsSync(file)) {
      mkdirSync(join(this.dir, id.slice(0, 2)), { recursive: true });
      const temp = `${file}.${String(process.pid)}.tmp`;
      writeFileSync(temp, data);
      renameSync(temp, file); // atomic: readers never see partial files
    }
    this.db.insert(assets).values({ id, mimeType, size: data.length }).onConflictDoNothing().run();
    return this.get(id) ?? { id, mimeType, size: data.length, createdAt: new Date() };
  }

  get(id: string): AssetRow | undefined {
    return this.db.select().from(assets).where(eq(assets.id, id)).get();
  }
}

/** Public, same-origin URL of an asset. */
export function assetUrl(id: string | null): string | null {
  return id ? `/api/assets/${id}` : null;
}
