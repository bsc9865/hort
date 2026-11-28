import { describe, expect, it } from 'vitest';
import { fromDateInput, inDays, isDue, toDateInput } from './reminder.js';

describe('reminder dates', () => {
  it('round-trips date inputs at 9:00 local time', () => {
    const iso = fromDateInput('2026-12-24');
    expect(iso).not.toBeNull();
    expect(new Date(iso ?? '').getHours()).toBe(9);
    expect(toDateInput(iso)).toBe('2026-12-24');
    expect(fromDateInput('')).toBeNull();
    expect(fromDateInput('24.12.2026')).toBeNull();
    expect(toDateInput(null)).toBe('');
  });

  it('snoozes by days and knows when a reminder is due', () => {
    const now = new Date(2026, 0, 31, 15, 0);
    expect(toDateInput(inDays(7, now))).toBe('2026-02-07');
    expect(isDue(new Date(2026, 0, 1).toISOString(), now.getTime())).toBe(true);
    expect(isDue(inDays(1, now), now.getTime())).toBe(false);
    expect(isDue(null)).toBe(false);
  });
});
