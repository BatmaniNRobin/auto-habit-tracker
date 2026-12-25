import { describe, expect, it } from 'vitest';
import type { HabitDay } from '../src/rules.js';
import { summarizeHabitDays } from '../src/stats.js';

function row(day: string, met: boolean): HabitDay {
  return { habitId: 'read', day, met, progress: met ? 1 : 0, value: met ? 1 : 0, details: {} };
}

describe('streaks, grace days, and weekly consistency', () => {
  it('bridges one miss with one grace day but counts only met days', () => {
    const summary = summarizeHabitDays(
      [row('2025-01-01', true), row('2025-01-02', false), row('2025-01-03', true), row('2025-01-04', true)],
      1,
    );
    expect(summary.currentStreak).toBe(3);
    expect(summary.longestStreak).toBe(3);
    expect(summary.weeklyConsistency).toBe(0.75);
    expect(summary.weeks[0]).toMatchObject({ weekStart: '2024-12-30', weekEnd: '2025-01-05', metDays: 3, totalDays: 4 });
  });

  it('breaks the streak after grace is exhausted', () => {
    const summary = summarizeHabitDays(
      [row('2025-01-01', true), row('2025-01-02', false), row('2025-01-03', false), row('2025-01-04', true)],
      1,
    );
    expect(summary.currentStreak).toBe(1);
    expect(summary.longestStreak).toBe(1);
  });
});
