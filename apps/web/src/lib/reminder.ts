/** Reminders (ADR 0051) are dates; they fall due at 9:00 local time on that day. */
const REMIND_HOUR = 9;

const pad = (n: number) => String(n).padStart(2, '0');

/** ISO date-time → value of an `<input type="date">` in local time ('' for none). */
export function toDateInput(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** `<input type="date">` value → ISO date-time at 9:00 local time; null for empty/invalid. */
export function fromDateInput(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), REMIND_HOUR);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** In `days` days at 9:00 local time (for "remind me in a week"). */
export function inDays(days: number, now = new Date()): string {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, REMIND_HOUR);
  return date.toISOString();
}

export function isDue(iso: string | null, now = Date.now()): boolean {
  return iso !== null && new Date(iso).getTime() <= now;
}
