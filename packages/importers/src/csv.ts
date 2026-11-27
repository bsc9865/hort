/**
 * Parses CSV (RFC 4180): quoted fields with commas, line breaks and doubled quotes; CRLF or LF;
 * a leading byte order mark is ignored. Returns rows of raw strings.
 */
export function parseCsv(text: string): string[][] {
  const input = text.startsWith('﻿') ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < input.length; i++) {
    const char = input.charAt(i);
    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"' && field === '') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Blank lines are not records.
  return rows.filter((r) => r.length > 1 || (r[0] ?? '').trim() !== '');
}

/** Rows as objects keyed by the lower-cased header names. */
export function csvRecords(text: string): { header: string[]; records: Record<string, string>[] } {
  const [head, ...rows] = parseCsv(text);
  const header = (head ?? []).map((name) => name.trim().toLowerCase());
  const records = rows.map((cells) =>
    Object.fromEntries(header.map((name, index) => [name, cells[index] ?? ''])),
  );
  return { header, records };
}
