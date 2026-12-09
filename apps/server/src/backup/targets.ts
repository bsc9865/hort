import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readdir, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { BACKUP_FILE_PATTERN } from '@hort/shared';
import { signS3Request } from './s3.js';

export interface StoredFile {
  name: string;
  size: number;
}

/** A place backups are written to and pruned in (ADR 0039). */
export interface BackupStore {
  put(name: string, path: string, size: number): Promise<void>;
  /** Hort backup files only (other files at the target are never touched). */
  list(): Promise<StoredFile[]>;
  remove(name: string): Promise<void>;
}

const UPLOAD_TIMEOUT_MS = 2 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 60 * 1000;

export class BackupTargetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupTargetError';
  }
}

async function expectOk(response: Response, what: string, allowed: number[] = []) {
  if (response.ok || allowed.includes(response.status)) return;
  const body = (await response.text().catch(() => '')).slice(0, 300).replace(/\s+/g, ' ');
  throw new BackupTargetError(`${what} failed: HTTP ${String(response.status)} ${body}`.trim());
}

const fileBody = (path: string) =>
  Readable.toWeb(createReadStream(path)) as unknown as ReadableStream<Uint8Array>;

export function localStore(dir: string): BackupStore {
  return {
    async put(name, path) {
      await mkdir(dir, { recursive: true });
      await copyFile(path, join(dir, name));
    },
    async list() {
      await mkdir(dir, { recursive: true });
      const names = (await readdir(dir)).filter((name) => BACKUP_FILE_PATTERN.test(name));
      return Promise.all(
        names.map(async (name) => ({ name, size: (await stat(join(dir, name))).size })),
      );
    },
    async remove(name) {
      await unlink(join(dir, name));
    },
  };
}

export interface WebDavOptions {
  /** Folder URL; a trailing slash is added. */
  url: string;
  username: string;
  password: string;
}

export function webdavStore(options: WebDavOptions): BackupStore {
  const base = options.url.endsWith('/') ? options.url : `${options.url}/`;
  const auth =
    options.username || options.password
      ? {
          authorization: `Basic ${Buffer.from(`${options.username}:${options.password}`).toString('base64')}`,
        }
      : {};
  const request = (
    method: string,
    url: string,
    init: RequestInit = {},
    timeout = REQUEST_TIMEOUT_MS,
  ) =>
    fetch(url, {
      ...init,
      method,
      headers: { ...auth, ...(init.headers as Record<string, string> | undefined) },
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
    });
  return {
    async put(name, path, size) {
      // Create the folder if it is missing (405: it exists already).
      await expectOk(await request('MKCOL', base), 'Creating the WebDAV folder', [405, 301]);
      const response = await request(
        'PUT',
        base + encodeURIComponent(name),
        {
          body: fileBody(path),
          headers: { 'content-type': 'application/zip', 'content-length': String(size) },
          duplex: 'half',
        },
        UPLOAD_TIMEOUT_MS,
      );
      await expectOk(response, 'Uploading to WebDAV');
    },
    async list() {
      const response = await request('PROPFIND', base, {
        headers: { depth: '1', 'content-type': 'application/xml' },
        body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getcontentlength/></d:prop></d:propfind>',
      });
      if (response.status === 404) return [];
      await expectOk(response, 'Listing the WebDAV folder');
      return parseWebDavListing(await response.text());
    },
    async remove(name) {
      await expectOk(
        await request('DELETE', base + encodeURIComponent(name)),
        'Deleting an old WebDAV backup',
        [404],
      );
    },
  };
}

/** Hort backups in a PROPFIND multistatus answer (namespace prefixes vary by server). */
export function parseWebDavListing(
  xml: string,
  pattern: RegExp = BACKUP_FILE_PATTERN,
): StoredFile[] {
  const files: StoredFile[] = [];
  for (const [block] of xml.matchAll(/<(?:[\w-]+:)?response\b[\s\S]*?<\/(?:[\w-]+:)?response>/gi)) {
    const href = /<(?:[\w-]+:)?href>([^<]*)<\/(?:[\w-]+:)?href>/i.exec(block)?.[1] ?? '';
    const name = decodeURIComponent(href.replace(/\/$/, '').split('/').pop() ?? '');
    if (!pattern.test(name)) continue;
    const size = Number(/<(?:[\w-]+:)?getcontentlength>(\d+)</i.exec(block)?.[1] ?? '0');
    files.push({ name, size });
  }
  return files;
}

export interface S3Options {
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  accessKeyId: string;
  secretAccessKey: string;
  pathStyle: boolean;
}

export function s3Store(options: S3Options, now = () => new Date()): BackupStore {
  const endpoint = new URL(options.endpoint);
  const prefix = options.prefix.replace(/^\/+/, '').replace(/\/?$/, options.prefix ? '/' : '');
  const credentials = {
    accessKeyId: options.accessKeyId,
    secretAccessKey: options.secretAccessKey,
    region: options.region || 'us-east-1',
  };
  const bucketUrl = () => {
    const url = new URL(endpoint);
    if (options.pathStyle) {
      url.pathname = `${url.pathname.replace(/\/$/, '')}/${options.bucket}/`;
    } else {
      url.host = `${options.bucket}.${url.host}`;
    }
    return url;
  };
  const objectUrl = (name: string) => {
    const url = bucketUrl();
    url.pathname = `${url.pathname}${prefix}${name}`
      .split('/')
      .map((part) => encodeURIComponent(decodeURIComponent(part)))
      .join('/');
    return url;
  };
  const send = (
    method: string,
    url: URL,
    extra: Record<string, string> = {},
    body?: ReadableStream<Uint8Array>,
    timeout = REQUEST_TIMEOUT_MS,
  ) => {
    const headers = signS3Request({
      method,
      url,
      headers: extra,
      payloadHash: body
        ? 'UNSIGNED-PAYLOAD'
        : 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      credentials,
      now: now(),
    });
    delete headers.host; // fetch sets it
    return fetch(url, {
      method,
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
      ...(body ? { body, duplex: 'half' } : {}),
    });
  };
  return {
    async put(name, path, size) {
      const response = await send(
        'PUT',
        objectUrl(name),
        { 'content-type': 'application/zip', 'content-length': String(size) },
        fileBody(path),
        UPLOAD_TIMEOUT_MS,
      );
      await expectOk(response, 'Uploading to S3');
    },
    async list() {
      const files: StoredFile[] = [];
      let token: string | null = null;
      do {
        const url = bucketUrl();
        url.searchParams.set('list-type', '2');
        url.searchParams.set('prefix', `${prefix}hort-backup-`);
        if (token) url.searchParams.set('continuation-token', token);
        const response = await send('GET', url);
        await expectOk(response, 'Listing the S3 bucket');
        const xml = await response.text();
        for (const [, block = ''] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
          const key = decodeXml(/<Key>([^<]*)<\/Key>/.exec(block)?.[1] ?? '');
          const name = key.slice(prefix.length);
          if (!BACKUP_FILE_PATTERN.test(name)) continue;
          files.push({ name, size: Number(/<Size>(\d+)<\/Size>/.exec(block)?.[1] ?? '0') });
        }
        token = xml.includes('<IsTruncated>true</IsTruncated>')
          ? decodeXml(/<NextContinuationToken>([^<]*)</.exec(xml)?.[1] ?? '') || null
          : null;
      } while (token);
      return files;
    },
    async remove(name) {
      await expectOk(await send('DELETE', objectUrl(name)), 'Deleting an old S3 backup', [404]);
    },
  };
}

const decodeXml = (value: string) =>
  value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
