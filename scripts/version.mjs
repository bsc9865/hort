// Sets or checks the version of every workspace package (one version for all of Hort).
//   node scripts/version.mjs 1.2.0        – set it
//   node scripts/version.mjs --check v1.2.0 – fail unless every package has it (release CI)
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const manifests = [
  'package.json',
  ...['apps', 'packages'].flatMap((dir) =>
    readdirSync(join(root, dir))
      .map((name) => join(dir, name, 'package.json'))
      .filter((path) => existsSync(join(root, path))),
  ),
];
const semver = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

const [first, second] = process.argv.slice(2);
const check = first === '--check';
const wanted = (check ? second : first)?.replace(/^v/, '');
if (!wanted || !semver.test(wanted)) {
  console.error('Usage: node scripts/version.mjs <x.y.z> | --check <vx.y.z>');
  process.exit(2);
}

let wrong = 0;
for (const path of manifests) {
  const file = join(root, path);
  const text = readFileSync(file, 'utf8');
  const data = JSON.parse(text);
  if (check) {
    if (data.version !== wanted) {
      console.error(`${path}: ${String(data.version)} (expected ${wanted})`);
      wrong += 1;
    }
  } else if (data.version !== wanted) {
    writeFileSync(file, text.replace(/"version": "[^"]*"/, `"version": "${wanted}"`));
    console.log(`${path}: ${wanted}`);
  }
}

// The desktop app (ADR 0083): Cargo.toml and its lock file carry the version too; the Tauri
// config reads it from Cargo.toml.
const cargoFiles = [
  [
    'apps/desktop/src-tauri/Cargo.toml',
    /(\[package\]\nname = "hort-desktop"\nversion = ")([^"]*)(")/,
  ],
  ['apps/desktop/src-tauri/Cargo.lock', /(name = "hort-desktop"\nversion = ")([^"]*)(")/],
  // The iPhone share extension (ADR 0087) must carry the app's version; the app itself takes it
  // from apps/desktop/package.json.
  [
    'apps/desktop/src-tauri/gen/apple/project.yml',
    /(HortShare:[\s\S]*?CFBundleShortVersionString: )([^\n]*)()/,
  ],
  [
    'apps/desktop/src-tauri/gen/apple/project.yml',
    /(HortShare:[\s\S]*?CFBundleVersion: ")([^"]*)(")/,
  ],
  [
    'apps/desktop/src-tauri/gen/apple/ShareExtension/Info.plist',
    /(<key>CFBundleShortVersionString<\/key>\s*<string>)([^<]*)(<)/,
  ],
  [
    'apps/desktop/src-tauri/gen/apple/ShareExtension/Info.plist',
    /(<key>CFBundleVersion<\/key>\s*<string>)([^<]*)(<)/,
  ],
];
for (const [path, pattern] of cargoFiles) {
  const file = join(root, path);
  if (!existsSync(file)) continue;
  const text = readFileSync(file, 'utf8');
  const current = pattern.exec(text)?.[2];
  if (check) {
    if (current !== wanted) {
      console.error(`${path}: ${String(current)} (expected ${wanted})`);
      wrong += 1;
    }
  } else if (current !== wanted) {
    writeFileSync(file, text.replace(pattern, `$1${wanted}$3`));
    console.log(`${path}: ${wanted}`);
  }
}
if (check && wrong > 0) process.exit(1);
