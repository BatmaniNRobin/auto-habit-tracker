import type { HabitDay } from './rules.js';
import { addDays, eachDay } from './time.js';

export interface WeekConsistency {
  weekStart: string;
  weekEnd: string;
  metDays: number;
  totalDays: number;
  consistency: number;
}

export interface HabitSummary {
  currentStreak: number;
  longestStreak: number;
  weeklyConsistency: number;
  weeks: WeekConsistency[];
}

function monday(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, date)).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

/**
 * Summarize evaluated days. A grace day preserves a streak across misses, but
 * only actually met days increment the streak count.
 */
export function summarizeHabitDays(rows: HabitDay[], graceDays = 0, endDay?: string): HabitSummary {
  const sorted = [...rows].sort((a, b) => a.day.localeCompare(b.day));
  if (sorted.length === 0) return { currentStreak: 0, longestStreak: 0, weeklyConsistency: 0, weeks: [] };
  const end = endDay ?? sorted[sorted.length - 1].day;
  const byDay = new Map(sorted.map((row) => [row.day, row.met]));
  let current = 0;
  let longest = 0;
  let misses = 0;
  for (const day of eachDay(sorted[0].day, end)) {
    if (byDay.get(day) === true) {
      current += 1;
      longest = Math.max(longest, current);
      misses = 0;
    } else {
      misses += 1;
      if (misses > graceDays) {
        current = 0;
        misses = 0;
      }
    }
  }

  const weeks = new Map<string, WeekConsistency>();
  for (const day of eachDay(sorted[0].day, end)) {
    const start = monday(day);
    const week = weeks.get(start) ?? { weekStart: start, weekEnd: addDays(start, 6), metDays: 0, totalDays: 0, consistency: 0 };
    week.totalDays += 1;
    if (byDay.get(day) === true) week.metDays += 1;
    week.consistency = week.metDays / week.totalDays;
    weeks.set(start, week);
  }
  const weekValues = [...weeks.values()];
  const finalWeek = weekValues[weekValues.length - 1];
  return {
    currentStreak: current,
    longestStreak: longest,
    weeklyConsistency: finalWeek?.consistency ?? 0,
    weeks: weekValues,
  };
}
