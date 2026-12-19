#!/usr/bin/env node
// Builds the searchable emoji list for collection symbols (apps/web/src/emoji/emoji-data.json)
// from Unicode's emoji-test.txt and CLDR's English and German names (ADR 0105).
//
//   node scripts/emoji-data.mjs <folder>
//
// <folder> holds the downloaded sources (pinned versions; the data changes once a year):
//   emoji-test.txt   https://unicode.org/Public/emoji/16.0/emoji-test.txt
//   ann-en.json      https://cdn.jsdelivr.net/npm/cldr-annotations-full@49.0.0/annotations/en/annotations.json
//   ann-de.json      …/annotations/de/annotations.json
//   der-en.json      https://cdn.jsdelivr.net/npm/cldr-annotations-derived-full@49.0.0/annotationsDerived/en/annotations.json
//   der-de.json      …/annotationsDerived/de/annotations.json
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Newer emoji are left out: older systems would show an empty box. */
const MAX_VERSION = 15.1;
const GROUPS = {
  'Smileys & Emotion': 'smileys',
  'People & Body': 'people',
  'Animals & Nature': 'nature',
  'Food & Drink': 'food',
  'Travel & Places': 'travel',
  Activities: 'activities',
  Objects: 'objects',
  Symbols: 'symbols',
  Flags: 'flags',
};
const SKIN_TONE = /[\u{1F3FB}-\u{1F3FF}]/u;

const folder = process.argv[2];
if (!folder) throw new Error('Usage: node scripts/emoji-data.mjs <folder with the sources>');
const read = (name) => readFileSync(join(folder, name), 'utf8');
const names = (lang) => {
  const plain = JSON.parse(read(`ann-${lang}.json`)).annotations.annotations;
  const derived = JSON.parse(read(`der-${lang}.json`)).annotationsDerived.annotations;
  return { ...derived, ...plain };
};
const en = names('en');
const de = names('de');
/** Name first, then the keywords that are not already in it; "|" separates them. */
const text = (table, emoji) => {
  const entry = table[emoji] ?? table[emoji.replace(/️/g, '')];
  if (!entry) return null;
  const name = entry.tts?.[0] ?? '';
  const words = (entry.default ?? []).filter((word) => word !== name);
  return [name, ...words].join('|').replace(/\s*\|\s*/g, '|');
};

const groups = Object.fromEntries(Object.values(GROUPS).map((id) => [id, []]));
let group = null;
let missing = 0;
for (const line of read('emoji-test.txt').split('\n')) {
  const heading = /^# group: (.+)$/.exec(line);
  if (heading) {
    group = GROUPS[heading[1].trim()] ?? null;
    continue;
  }
  const match = /^[0-9A-F ]+;\s*fully-qualified\s*#\s*(\S+)\s+E(\d+\.\d+)/.exec(line);
  if (!match || !group) continue;
  const [, emoji, version] = match;
  if (Number(version) > MAX_VERSION || SKIN_TONE.test(emoji)) continue;
  const english = text(en, emoji);
  const german = text(de, emoji);
  if (!english || !german) {
    missing++;
    continue;
  }
  groups[group].push([emoji, english, german]);
}

const out = new URL('../apps/web/src/emoji/emoji-data.json', import.meta.url);
writeFileSync(out, `${JSON.stringify({ version: 'CLDR 49, Emoji 16.0 (≤ 15.1)', groups })}\n`);
const count = Object.values(groups).reduce((sum, list) => sum + list.length, 0);
console.log(`${String(count)} emoji written, ${String(missing)} without names skipped`);
