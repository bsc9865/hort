import { inflateRawSync } from 'node:zlib';
import { InvalidImportFileError } from './netscape.js';

/** Guards against zip bombs: export archives are a few MB of text. */
export const ZIP_MAX_ENTRIES = 20_000;
export const ZIP_MAX_TOTAL_BYTES = 200 * 1024 * 1024;

export interface ZipEntry {
  name: string;
  data: Buffer;
}

export const isZip = (data: Buffer) => data.length >= 4 && data.readUInt32LE(0) === 0x04034b50;

/**
 * Reads the files of a ZIP archive (stored or deflated, no encryption, no ZIP64) through the
 * central directory. Directories are skipped. Sizes are limited before and while inflating.
 */
export function readZip(data: Buffer): ZipEntry[] {
  const invalid = () => new InvalidImportFileError('Not a readable ZIP archive', 'zip_unreadable');
  // End of central directory: the last 22 bytes plus an optional comment of up to 64 KB.
  let eocd = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 0xffff); i--) {
    if (data.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw invalid();
  const count = data.readUInt16LE(eocd + 10);
  let offset = data.readUInt32LE(eocd + 16);
  if (count > ZIP_MAX_ENTRIES)
    throw new InvalidImportFileError('Too many files in the archive', 'zip_too_large');

  const entries: ZipEntry[] = [];
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (offset + 46 > data.length || data.readUInt32LE(offset) !== 0x02014b50) throw invalid();
    const flags = data.readUInt16LE(offset + 8);
    const method = data.readUInt16LE(offset + 10);
    const compressedSize = data.readUInt32LE(offset + 20);
    const size = data.readUInt32LE(offset + 24);
    const nameLength = data.readUInt16LE(offset + 28);
    const extraLength = data.readUInt16LE(offset + 30);
    const commentLength = data.readUInt16LE(offset + 32);
    const localOffset = data.readUInt32LE(offset + 42);
    const name = data.toString('utf8', offset + 46, offset + 46 + nameLength);
    offset += 46 + nameLength + extraLength + commentLength;

    if (name.endsWith('/')) continue;
    if (flags & 0x1)
      throw new InvalidImportFileError('Encrypted archives are not supported', 'zip_unsupported');
    total += size;
    if (total > ZIP_MAX_TOTAL_BYTES)
      throw new InvalidImportFileError('The archive is too large', 'zip_too_large');

    if (localOffset + 30 > data.length || data.readUInt32LE(localOffset) !== 0x04034b50) {
      throw invalid();
    }
    const start =
      localOffset + 30 + data.readUInt16LE(localOffset + 26) + data.readUInt16LE(localOffset + 28);
    const raw = data.subarray(start, start + compressedSize);
    if (raw.length !== compressedSize) throw invalid();
    let content: Buffer;
    if (method === 0) content = Buffer.from(raw);
    else if (method === 8) {
      try {
        content = inflateRawSync(raw, { maxOutputLength: Math.max(size, 1) });
      } catch {
        // Corrupt data or more output than declared (a bomb disguising its size).
        throw invalid();
      }
    } else
      throw new InvalidImportFileError('Unsupported compression in the archive', 'zip_unsupported');
    entries.push({ name, data: content });
  }
  return entries;
}
