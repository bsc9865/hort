import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readZip } from '@hort/importers';
import { afterEach, describe, expect, it } from 'vitest';
import { signS3Request } from './s3.js';
import { ZipFileWriter } from './zip-writer.js';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('ZipFileWriter', () => {
  it('writes an archive any ZIP reader understands', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hort-zip-'));
    dirs.push(dir);
    const big = Buffer.alloc(3 * 1024 * 1024, 'abc');
    writeFileSync(join(dir, 'db'), big);
    const zip = new ZipFileWriter(join(dir, 'out.zip'));
    await zip.addFile('hort.db', join(dir, 'db'));
    await zip.addBuffer('exports/ädä.json', Buffer.from('{"ok":true}'));
    await zip.addBuffer('empty.txt', Buffer.alloc(0));
    const size = await zip.finish();
    const data = readFileSync(join(dir, 'out.zip'));
    expect(size).toBe(data.length);
    expect(size).toBeLessThan(big.length / 10);
    const entries = readZip(data);
    expect(entries.map((e) => e.name)).toEqual(['hort.db', 'exports/ädä.json', 'empty.txt']);
    expect(entries[0]?.data.equals(big)).toBe(true);
    expect(entries[1]?.data.toString()).toBe('{"ok":true}');
    expect(entries[2]?.data.length).toBe(0);
  });
});

describe('S3 signature (SigV4)', () => {
  it('matches the AWS documentation example (GET object with range)', () => {
    const headers = signS3Request({
      method: 'GET',
      url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'),
      headers: { range: 'bytes=0-9' },
      payloadHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      credentials: {
        accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
        secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
        region: 'us-east-1',
      },
      now: new Date('2013-05-24T00:00:00Z'),
    });
    expect(headers.authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
    );
  });
});
