import { crc32 } from 'node:zlib';

/** An uncompressed ZIP archive (enough for EPUB tests). */
function storedZip(files: { name: string; data: string }[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name);
    const data = Buffer.from(file.data);
    const crc = crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(header, name, data);
    central.push(entry, name);
    offset += 30 + name.length + data.length;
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

/** A minimal EPUB 3 with chapters in spine order (for upload and search tests). */
export function textEpub(chapters: string[]): Buffer {
  const items = chapters
    .map(
      (_, i) =>
        `<item id="c${String(i)}" href="text/c${String(i)}.xhtml" media-type="application/xhtml+xml"/>`,
    )
    .join('');
  // The spine lists the chapters backwards, so tests can see that its order wins.
  const spine = chapters
    .map((_, i) => `<itemref idref="c${String(chapters.length - 1 - i)}"/>`)
    .join('');
  return storedZip([
    { name: 'mimetype', data: 'application/epub+zip' },
    {
      name: 'META-INF/container.xml',
      data: '<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    },
    {
      name: 'OEBPS/book.opf',
      data: `<package><manifest>${items}</manifest><spine>${spine}</spine></package>`,
    },
    ...chapters.map((text, i) => ({
      name: `OEBPS/text/c${String(i)}.xhtml`,
      data: `<html><head><title>x</title><style>p{}</style></head><body><p>${text}</p></body></html>`,
    })),
  ]);
}
