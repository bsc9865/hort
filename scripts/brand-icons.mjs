#!/usr/bin/env node
// Renders the Hort logo (docs/DESIGN.md, ADR 0090) into every icon the apps need, from one
// drawing: a petrol tile with a white "H" and an amber centre.
//   node scripts/brand-icons.mjs        – writes the icons, then run the tauri icon step it prints
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PETROL = '#0E7C6B';
const AMBER = '#F2B33D';

/** The mark on a 32-unit grid; `scale` shrinks it around the centre (safe zones). */
const glyph = (scale = 1) =>
  `<g transform="translate(16 16) scale(${String(scale)}) translate(-16 -16)">` +
  `<path d="M9.5 22V10M22.5 22V10M9.5 16h13" stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round" fill="none"/>` +
  `<circle cx="16" cy="16" r="2.8" fill="${AMBER}"/></g>`;

/** Rounded tile (web, extension, Windows, Linux). */
export const tile = (radius = 10) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="${String(radius)}" fill="${PETROL}"/>${glyph()}</svg>`;
/** Full square: iOS and the home screen round the corners themselves. */
const square = (scale = 1) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="${PETROL}"/>${glyph(scale)}</svg>`;
/** macOS: the rounded square sits inside a transparent margin (Big Sur icon grid, 824/1024). */
const mac = () =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><rect x="100" y="100" width="824" height="824" rx="185" fill="${PETROL}"/>` +
  `<g transform="translate(100 100) scale(25.75)">${glyph()}</g></svg>`;

async function render(page, svg, size, file) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${String(size)}" height="${String(size)}" `)}</body></html>`,
  );
  mkdirSync(dirname(file), { recursive: true });
  await page.screenshot({
    path: file,
    omitBackground: true,
    clip: { x: 0, y: 0, width: size, height: size },
  });
}

const browser = await chromium.launch();
const page = await browser.newPage();
const web = join(root, 'apps/web/public');
writeFileSync(join(web, 'favicon.svg'), `${tile(8)}\n`);
await render(page, tile(), 192, join(web, 'icons/icon-192.png'));
await render(page, tile(), 512, join(web, 'icons/icon-512.png'));
// Maskable: the mark within the 80 % safe zone.
await render(page, square(0.8), 512, join(web, 'icons/maskable-512.png'));
await render(page, square(), 180, join(web, 'icons/apple-touch-icon.png'));
for (const size of [16, 32, 48, 96, 128]) {
  await render(
    page,
    tile(size <= 32 ? 7 : 9),
    size,
    join(root, `apps/extension/public/icon/${String(size)}.png`),
  );
}
const work = join(root, 'apps/desktop/src-tauri/icons/source');
await render(page, tile(), 1024, join(work, 'tile.png'));
await render(page, mac(), 1024, join(work, 'mac.png'));
await render(page, square(), 1024, join(work, 'square.png'));
await browser.close();
console.log(`Done. Then, in apps/desktop:
  pnpm exec tauri icon src-tauri/icons/source/tile.png       # Windows, Linux, iOS sets
  pnpm exec tauri icon src-tauri/icons/source/mac.png -o /tmp/hort-mac && cp /tmp/hort-mac/icon.icns src-tauri/icons/
  pnpm exec tauri icon src-tauri/icons/source/square.png -o /tmp/hort-ios && cp /tmp/hort-ios/ios/* src-tauri/gen/apple/Assets.xcassets/AppIcon.appiconset/
  # The App Store refuses icons with an alpha channel:
  for f in src-tauri/gen/apple/Assets.xcassets/AppIcon.appiconset/*.png; do sips -s format jpeg "$f" --out /tmp/i.jpg && sips -s format png /tmp/i.jpg --out "$f"; done
  rm -rf src-tauri/icons/source src-tauri/icons/android src-tauri/icons/ios src-tauri/icons/Square* src-tauri/icons/StoreLogo.png`);
