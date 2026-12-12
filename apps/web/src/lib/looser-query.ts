/** The front part of each longer word: "wikipeda" → "wikip" (finds "Wikipedia" by prefix). */
export function looserQuery(q: string): string {
  return q
    .trim()
    .split(/\s+/)
    .map((word) =>
      /^[\p{L}\p{N}]+$/u.test(word) && word.length > 4
        ? word.slice(0, Math.max(4, Math.ceil(word.length * 0.6)))
        : word,
    )
    .join(' ');
}
