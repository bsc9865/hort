#!/usr/bin/env node
// Writes `latest.json`, the update manifest the desktop app reads (ADR 0085), from the signed
// updater packages of a release. The release workflow attaches it to the GitHub release; the
// app asks for `releases/latest/download/latest.json`.
//
//   node scripts/updater-manifest.mjs <dir with packages and .sig files> <version> <notes.md> > latest.json
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY = 'https://github.com/bsc9865/hort';

/**
 * Which manifest keys a package serves. The updater looks for `{os}-{arch}-{bundle}` first and
 * then `{os}-{arch}`; the macOS package is universal, so it serves both architectures.
 */
const KINDS = [
  {
    suffix: '.app.tar.gz',
    keys: ['darwin-aarch64', 'darwin-x86_64', 'darwin-aarch64-app', 'darwin-x86_64-app'],
  },
  { suffix: '-setup.exe', keys: ['windows-x86_64', 'windows-x86_64-nsis'] },
  { suffix: '.msi', keys: ['windows-x86_64-msi'] },
  { suffix: '.AppImage', keys: ['linux-x86_64', 'linux-x86_64-appimage'] },
  { suffix: '.deb', keys: ['linux-x86_64-deb'] },
];
/** Without these the release would leave users of a platform without updates. */
const REQUIRED = ['darwin-aarch64', 'windows-x86_64', 'linux-x86_64'];

/**
 * @param {{ files: { name: string, signature: string }[], version: string, notes: string,
 *   pubDate: string, baseUrl?: string }} input
 */
export function buildManifest({ files, version, notes, pubDate, baseUrl }) {
  const base = baseUrl ?? `${REPOSITORY}/releases/download/v${version}`;
  /** @type {Record<string, { signature: string, url: string }>} */
  const platforms = {};
  for (const file of files) {
    const kind = KINDS.find((k) => file.name.endsWith(k.suffix));
    if (!kind) continue;
    const entry = {
      signature: file.signature.trim(),
      url: `${base}/${encodeURIComponent(file.name)}`,
    };
    for (const key of kind.keys) {
      if (platforms[key]) throw new Error(`Two packages for ${key}: ${file.name}`);
      platforms[key] = entry;
    }
  }
  const missing = REQUIRED.filter((key) => !platforms[key]);
  if (missing.length > 0) throw new Error(`No signed package for ${missing.join(', ')}`);
  return { version, notes: notes.trim(), pub_date: pubDate, platforms };
}

/** The signed packages in a folder (searched recursively): each file next to its `.sig`. */
export function signedFiles(dir) {
  const all = [];
  const walk = (folder) => {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name);
      if (statSync(path).isDirectory()) walk(path);
      else all.push(path);
    }
  };
  walk(dir);
  return all
    .filter((path) => all.includes(`${path}.sig`))
    .map((path) => ({ name: basename(path), signature: readFileSync(`${path}.sig`, 'utf8') }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir, version, notesFile] = process.argv.slice(2);
  if (!dir || !version || !notesFile) {
    console.error('Usage: updater-manifest.mjs <dir> <version> <notes.md>');
    process.exit(2);
  }
  const manifest = buildManifest({
    files: signedFiles(dir),
    version,
    notes: readFileSync(notesFile, 'utf8'),
    pubDate: new Date().toISOString(),
  });
  process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
}
