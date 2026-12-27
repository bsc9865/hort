import type { ExportV1, ImportFormat } from '@hort/shared';
import {
  detectCsv,
  parseInstapaperCsv,
  parseGenericCsv,
  parsePocketCsv,
  parseRaindropCsv,
} from './formats/csv-formats.js';
import {
  asImportError,
  detectJson,
  parseKarakeepJson,
  parseLinkwardenJson,
  parseOmnivoreJson,
  parsePinboardJson,
} from './formats/json-formats.js';
import { looksLikePocketHtml, parsePocketHtml } from './formats/pocket-html.js';
import {
  isRedditExport,
  isTwitterArchive,
  isYoutubeTakeout,
  parseRedditExport,
  parseTwitterArchive,
  parseYoutubeTakeout,
} from './formats/social.js';
import { looksLikeHortExport, parseHortExport } from './hort-json.js';
import { InvalidImportFileError, parseNetscapeBookmarks, type ParsedImport } from './netscape.js';
import { isZip, readZip, type ZipEntry } from './zip.js';

export type DetectedImport =
  | { format: 'hort'; data: ExportV1 }
  | { format: Exclude<ImportFormat, 'hort'>; parsed: ParsedImport };

/** Turns raw HTML bytes into text (charset from BOM, meta tag or the upload's content type). */
export type HtmlDecoder = (data: Buffer) => string;

const utf8 = (data: Buffer) => {
  const text = data.toString('utf8');
  return text.startsWith('﻿') ? text.slice(1) : text;
};

function parseJsonText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new InvalidImportFileError(
      `Not valid JSON: ${cause instanceof Error ? cause.message : String(cause)}`,
      'invalid_json',
    );
  }
}

/**
 * Recognizes an export file by its content – not by its name – and parses it: Hort JSON,
 * Netscape HTML (browsers and most services), Raindrop, Instapaper and Pocket CSV, the classic
 * Pocket HTML, Pinboard, Karakeep, Linkwarden and Omnivore JSON, and ZIP archives of these.
 */
export function parseImportFile(data: Buffer, decodeHtml: HtmlDecoder): DetectedImport {
  if (isZip(data)) return parseZipImport(readZip(data), decodeHtml);
  const text = utf8(data);
  if (looksLikeHortExport(text)) return { format: 'hort', data: parseHortExport(text) };

  const start = text.trimStart()[0];
  if (start === '{' || start === '[') {
    const json = parseJsonText(text);
    try {
      switch (detectJson(json)) {
        case 'pinboard':
          return { format: 'pinboard', parsed: parsePinboardJson(json) };
        case 'karakeep':
          return { format: 'karakeep', parsed: parseKarakeepJson(json) };
        case 'linkwarden':
          return { format: 'linkwarden', parsed: parseLinkwardenJson(json) };
        case 'omnivore':
          return { format: 'omnivore', parsed: parseOmnivoreJson([json]) };
        case null:
          throw new InvalidImportFileError('Unknown JSON format', 'unknown_json');
      }
    } catch (error) {
      return asImportError(error);
    }
  }

  switch (detectCsv(text)) {
    case 'raindrop':
      return { format: 'raindrop', parsed: parseRaindropCsv(text) };
    case 'instapaper':
      return { format: 'instapaper', parsed: parseInstapaperCsv(text) };
    case 'pocket':
      return { format: 'pocket', parsed: parsePocketCsv(text) };
    case 'csv':
      return { format: 'csv', parsed: parseGenericCsv(text) };
    case null:
      if (looksLikeCsv(text)) {
        throw new InvalidImportFileError('No "url" column in the CSV file', 'unknown_csv');
      }
      break;
  }

  const html = decodeHtml(data);
  if (looksLikePocketHtml(html)) return { format: 'pocket', parsed: parsePocketHtml(html) };
  return { format: 'netscape', parsed: parseNetscapeBookmarks(html) };
}

/** A header line of comma-separated names, not HTML: a table whose columns are unknown. */
function looksLikeCsv(text: string): boolean {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  return firstLine.includes(',') && !firstLine.includes('<');
}

const junk = (name: string) => /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$)/.test(name);

function merge(parts: ParsedImport[]): ParsedImport {
  return {
    bookmarks: parts.flatMap((part) => part.bookmarks),
    folders: parts.flatMap((part) => part.folders),
    skipped: parts.flatMap((part) => part.skipped),
  };
}

/** Omnivore and Pocket ship ZIP archives; any archive with a single export file works too. */
function parseZipImport(entries: ZipEntry[], decodeHtml: HtmlDecoder): DetectedImport {
  const files = entries.filter((entry) => !junk(entry.name));

  // Archives of social services (ADR 0068), recognized by their well-known file names.
  if (isTwitterArchive(files)) return { format: 'twitter', parsed: parseTwitterArchive(files) };
  if (isRedditExport(files)) return { format: 'reddit', parsed: parseRedditExport(files) };
  if (isYoutubeTakeout(files)) return { format: 'youtube', parsed: parseYoutubeTakeout(files) };

  const metadata = files.filter((entry) => /(^|\/)metadata_[^/]*\.json$/i.test(entry.name));
  if (metadata.length > 0) {
    const highlights = new Map<string, string>();
    for (const entry of files) {
      const slug = /(^|\/)highlights\/([^/]+)\.md$/i.exec(entry.name)?.[2];
      if (slug) highlights.set(slug, utf8(entry.data));
    }
    try {
      return {
        format: 'omnivore',
        parsed: parseOmnivoreJson(
          metadata.map((entry) => parseJsonText(utf8(entry.data))),
          highlights,
        ),
      };
    } catch (error) {
      return asImportError(error);
    }
  }

  const pocket = files.filter(
    (entry) =>
      entry.name.toLowerCase().endsWith('.csv') && detectCsv(utf8(entry.data)) === 'pocket',
  );
  if (pocket.length > 0) {
    return {
      format: 'pocket',
      parsed: merge(pocket.map((entry) => parsePocketCsv(utf8(entry.data)))),
    };
  }

  const candidates = files.filter((entry) => /\.(html?|json|csv)$/i.test(entry.name));
  const [only] = candidates;
  if (candidates.length === 1 && only && !isZip(only.data)) {
    return parseImportFile(only.data, decodeHtml);
  }
  throw new InvalidImportFileError(
    'The archive contains no supported export file',
    'zip_unsupported',
  );
}
