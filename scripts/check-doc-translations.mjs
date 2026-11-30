// Checks that translated guides stay in step with their English original: same headings per
// level (in the same order and numbering), same number of tables, table rows, code blocks,
// keyboard keys and links to other files. Run in CI; see CLAUDE.md ("bilingual guides").
//   node scripts/check-doc-translations.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const docs = new URL('../docs/', import.meta.url).pathname;
const pairs = readdirSync(docs)
  .filter((name) => name.endsWith('.de.md'))
  .map((name) => [name.replace(/\.de\.md$/, '.md'), name]);

/** The parts of a guide that must match between languages. */
function shape(text) {
  const lines = text.split('\n');
  let inCode = false;
  const out = { headings: [], tables: 0, tableRows: 0, codeBlocks: 0, keys: 0, fileLinks: [] };
  let inTable = false;
  for (const line of lines) {
    if (line.startsWith('```')) {
      if (!inCode) out.codeBlocks += 1;
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const heading = /^(#{2,4})\s+(\d+\.)?/.exec(line);
    if (heading) out.headings.push(`${heading[1]}${heading[2] ?? ''}`);
    const isRow = line.startsWith('|');
    if (isRow && !inTable) out.tables += 1;
    if (isRow && !/^\|[\s:|-]+\|$/.test(line)) out.tableRows += 1;
    inTable = isRow;
    out.keys += (line.match(/<kbd>/g) ?? []).length;
    for (const match of line.matchAll(/\]\(([^)#]+\.md)/g)) {
      // The translation may point to translated guides instead of the English ones.
      out.fileLinks.push(match[1].replace(/\.de\.md$/, '.md'));
    }
  }
  out.fileLinks.sort();
  return out;
}

let failures = 0;
for (const [original, translation] of pairs) {
  const a = shape(readFileSync(join(docs, original), 'utf8'));
  const b = shape(readFileSync(join(docs, translation), 'utf8'));
  // The translation links back to the original once; ignore that link.
  b.fileLinks.splice(b.fileLinks.indexOf(original), 1);
  if (a.fileLinks.includes(translation.replace(/\.de\.md$/, '.md'))) {
    a.fileLinks.splice(a.fileLinks.indexOf(translation.replace(/\.de\.md$/, '.md')), 1);
  }
  for (const key of Object.keys(a)) {
    const left = JSON.stringify(a[key]);
    const right = JSON.stringify(b[key]);
    if (left !== right) {
      console.error(
        `docs/${translation} differs from docs/${original} in ${key}:\n  ${original}: ${left}\n  ${translation}: ${right}`,
      );
      failures += 1;
    }
  }
}
if (pairs.length === 0) console.error('No translated guides found.');
if (failures > 0) process.exit(1);
console.log(`${String(pairs.length)} translated guides in step with the English originals.`);
