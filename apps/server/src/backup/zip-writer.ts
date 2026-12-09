import { createReadStream, createWriteStream, type WriteStream } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { crc32, createDeflateRaw, deflateRawSync } from 'node:zlib';

const LIMIT = 0xffffffff; // no ZIP64: entries and archive below 4 GiB

interface Written {
  name: Buffer;
  crc: number;
  compressed: number;
  size: number;
  offset: number;
}

/**
 * Streams a ZIP archive to a file: entries are deflated on the fly (data descriptors after each
 * entry), so large database snapshots never sit in memory.
 */
export class ZipFileWriter {
  private readonly out: WriteStream;
  private readonly entries: Written[] = [];
  private offset = 0;

  constructor(path: string) {
    this.out = createWriteStream(path, { flags: 'wx', mode: 0o600 });
  }

  private write(data: Buffer): Promise<void> {
    this.offset += data.length;
    return new Promise((resolve, reject) => {
      this.out.write(data, (error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }

  addBuffer(name: string, data: Buffer): Promise<void> {
    return this.add(name, Readable.from([data]));
  }

  addFile(name: string, path: string): Promise<void> {
    return this.add(name, createReadStream(path));
  }

  private async add(fileName: string, source: Readable): Promise<void> {
    const name = Buffer.from(fileName, 'utf8');
    const offset = this.offset;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4); // version needed
    header.writeUInt16LE(0x0808, 6); // data descriptor + UTF-8 names
    header.writeUInt16LE(8, 8); // deflate
    header.writeUInt16LE(name.length, 26);
    await this.write(Buffer.concat([header, name]));

    let crc = 0;
    let size = 0;
    let compressed = 0;
    const measure = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        crc = crc32(chunk, crc);
        size += chunk.length;
        done(null, chunk);
      },
    });
    const sink = new Transform({
      transform: (chunk: Buffer, _encoding, done) => {
        compressed += chunk.length;
        this.write(chunk).then(() => {
          done();
        }, done);
      },
    });
    await pipeline(source, measure, createDeflateRaw(), sink);
    if (size > LIMIT || compressed > LIMIT || this.offset > LIMIT) {
      throw new Error('Backup entry too large for a ZIP without ZIP64 (4 GiB)');
    }
    const descriptor = Buffer.alloc(16);
    descriptor.writeUInt32LE(0x08074b50, 0);
    descriptor.writeUInt32LE(crc, 4);
    descriptor.writeUInt32LE(compressed, 8);
    descriptor.writeUInt32LE(size, 12);
    await this.write(descriptor);
    this.entries.push({ name, crc, compressed, size, offset });
  }

  /** Writes the central directory and closes the file; returns the archive size. */
  async finish(): Promise<number> {
    const start = this.offset;
    for (const entry of this.entries) {
      const central = Buffer.alloc(46);
      central.writeUInt32LE(0x02014b50, 0);
      central.writeUInt16LE(20, 4);
      central.writeUInt16LE(20, 6);
      central.writeUInt16LE(0x0808, 8);
      central.writeUInt16LE(8, 10);
      central.writeUInt32LE(entry.crc, 16);
      central.writeUInt32LE(entry.compressed, 20);
      central.writeUInt32LE(entry.size, 24);
      central.writeUInt16LE(entry.name.length, 28);
      central.writeUInt32LE(entry.offset, 42);
      await this.write(Buffer.concat([central, entry.name]));
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.entries.length, 8);
    end.writeUInt16LE(this.entries.length, 10);
    end.writeUInt32LE(this.offset - start, 12);
    end.writeUInt32LE(start, 16);
    await this.write(end);
    await new Promise<void>((resolve, reject) => {
      this.out.end((error?: Error | null) => {
        if (error) reject(error);
        else resolve();
      });
    });
    return this.offset;
  }

  /** Stops writing after an error (the caller deletes the partial file). */
  abort(): void {
    this.out.destroy();
  }
}

/**
 * A small ZIP archive in memory (exports of Markdown notes): sizes and checksums go into the
 * local headers, no data descriptors. Same 4 GiB limit as above.
 */
/** `store`: kept uncompressed (an EPUB's `mimetype` must be). */
export function zipInMemory(files: { name: string; data: Buffer; store?: boolean }[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8');
    const compressed = file.store ? file.data : deflateRawSync(file.data);
    const method = file.store ? 0 : 8;
    const crc = crc32(file.data);
    if (offset + compressed.length > LIMIT) throw new Error('Export too large for a ZIP');
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x0800, 6); // UTF-8 names
    header.writeUInt16LE(method, 8);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(file.data.length, 22);
    header.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(compressed.length, 20);
    entry.writeUInt32LE(file.data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);
    parts.push(header, name, compressed);
    offset += header.length + name.length + compressed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}
