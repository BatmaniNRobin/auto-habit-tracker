import type { HabitEvent } from './events.js';
import { pairReadingEvents } from './reading.js';
import { evaluateHabitDays, type HabitRule } from './rules.js';
import { addDays, DEFAULT_TIMEZONE, localDateTimeParts, logicalDay } from './time.js';

export type RecapJson = string | number | boolean | null | RecapJson[] | { [key: string]: RecapJson };

export interface RecapCard {
  id: string;
  kind: 'metric' | 'highlight' | 'archetype';
  title: string;
  value: string | number;
  unit?: string;
  details: Record<string, RecapJson>;
}

export interface RecapSnapshot {
  year: number;
  logic_version: string;
  generated_at: string;
  cards: RecapCard[];
}

export interface RecapOptions {
  generatedAt?: string;
  logicVersion?: string;
  timezone?: string;
  readingMinutesTarget?: number;
  rules?: HabitRule[];
  now?: Date;
}

export const RECAP_LOGIC_VERSION = 'wrapped-v1';

const DEFAULT_RULES: HabitRule[] = [
  {
    id: 'brushed',
    when: 'exists(type=brush, win=morning) and exists(type=brush, win=evening)',
    partial: 'windows_met / 2',
  },
  { id: 'flossed', when: 'exists(type=floss)' },
  { id: 'vitamins', when: 'exists(type=vitamins)' },
  { id: 'read', when: 'sum(payload.minutes, type=reading) >= $reading_minutes' },
  { id: 'studied_spanish', when: 'count(source=polyglot, type=review) >= 20' },
];

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function round(value: number, places = 2): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function monday(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, date)).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

function longestStreak(rows: { habitId: string; day: string; met: boolean }[]) {
  const byHabit = new Map<string, typeof rows>();
  for (const row of rows) {
    const habitRows = byHabit.get(row.habitId) ?? [];
    habitRows.push(row);
    byHabit.set(row.habitId, habitRows);
  }
  let best = { habitId: '', length: 0, startDay: '', endDay: '' };
  for (const [habitId, habitRows] of byHabit) {
    let length = 0;
    let start = '';
    for (const row of [...habitRows].sort((a, b) => a.day.localeCompare(b.day))) {
      if (row.met) {
        if (length === 0) start = row.day;
        length += 1;
        if (
          length > best.length ||
          (length === best.length && length > 0 && `${habitId}:${start}` < `${best.habitId}:${best.startDay}`)
        ) {
          best = { habitId, length, startDay: start, endDay: row.day };
        }
      } else {
        length = 0;
      }
    }
  }
  return best;
}

function bestMonth(rows: { day: string; met: boolean }[]) {
  const months = new Map<string, { met: number; total: number }>();
  for (const row of rows) {
    const month = row.day.slice(0, 7);
    const current = months.get(month) ?? { met: 0, total: 0 };
    current.total += 1;
    if (row.met) current.met += 1;
    months.set(month, current);
  }
  return [...months.entries()].sort((a, b) => {
    const rateA = a[1].met / a[1].total;
    const rateB = b[1].met / b[1].total;
    if (rateA !== rateB) return rateB - rateA;
    if (a[1].met !== b[1].met) return b[1].met - a[1].met;
    return a[0].localeCompare(b[0]);
  })[0];
}

function toughestWeek(rows: { day: string; met: boolean }[]) {
  const weeks = new Map<string, { met: number; total: number }>();
  for (const row of rows) {
    const start = monday(row.day);
    const current = weeks.get(start) ?? { met: 0, total: 0 };
    current.total += 1;
    if (row.met) current.met += 1;
    weeks.set(start, current);
  }
  const [weekStart, totals] = [...weeks.entries()].sort((a, b) => {
    const rateA = a[1].met / a[1].total;
    const rateB = b[1].met / b[1].total;
    if (rateA !== rateB) return rateA - rateB;
    return a[0].localeCompare(b[0]);
  })[0];
  return { weekStart, weekEnd: addDays(weekStart, 6), ...totals, consistency: round(totals.met / totals.total, 4) };
}

function comeback(rows: { habitId: string; day: string; met: boolean }[]) {
  const byHabit = new Map<string, typeof rows>();
  for (const row of rows) {
    const habitRows = byHabit.get(row.habitId) ?? [];
    habitRows.push(row);
    byHabit.set(row.habitId, habitRows);
  }
  let best = { habitId: '', gapDays: 0, comebackDay: '', followingStreak: 0 };
  for (const [habitId, unordered] of byHabit) {
    const habitRows = [...unordered].sort((a, b) => a.day.localeCompare(b.day));
    let seenMet = false;
    let misses = 0;
    for (let index = 0; index < habitRows.length; index += 1) {
      const row = habitRows[index];
      if (!row.met) {
        if (seenMet) misses += 1;
        continue;
      }
      if (seenMet && misses > 0) {
        let followingStreak = 0;
        for (let cursor = index; cursor < habitRows.length && habitRows[cursor].met; cursor += 1) followingStreak += 1;
        if (
          misses > best.gapDays ||
          (misses === best.gapDays && followingStreak > best.followingStreak) ||
          (misses === best.gapDays && followingStreak === best.followingStreak && habitId < best.habitId)
        ) {
          best = { habitId, gapDays: misses, comebackDay: row.day, followingStreak };
        }
      }
      seenMet = true;
      misses = 0;
    }
  }
  return best;
}

function readingStats(events: HabitEvent[], timezone: string, now: Date, year: number) {
  const yearPrefix = `${year}-`;
  const sessions = pairReadingEvents(events, now).sessions.filter(
    (session) => logicalDay(session.stopTs, timezone).startsWith(yearPrefix),
  );
  const minutesByHour = new Map<number, number>();
  let minutes = 0;
  for (const session of sessions) {
    minutes += session.minutes;
    const hour = localDateTimeParts(session.startTs, timezone).hour;
    minutesByHour.set(hour, (minutesByHour.get(hour) ?? 0) + session.minutes);
  }
  const peak = [...minutesByHour.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  return {
    minutes: round(minutes),
    hours: round(minutes / 60),
    peakHour: peak?.[0] ?? null,
    peakHourMinutes: round(peak?.[1] ?? 0),
    sessionCount: sessions.length,
  };
}

function externalStats(events: HabitEvent[]) {
  const interesting = ['lifted', 'protein_goal', 'shipped_code'];
  const counts: Record<string, number> = {};
  for (const type of interesting) counts[type] = events.filter((event) => event.type === type).length;
  counts.polyglot_reviews = events.filter((event) => event.source === 'polyglot' && event.type === 'review').length;
  return counts;
}

function archetype(input: {
  consistency: number;
  longestLength: number;
  comebackGap: number;
  readingHours: number;
  peakHour: number | null;
}): { label: string; rationale: string } {
  if (input.comebackGap >= 14) return { label: 'Comeback Kid', rationale: 'the longest absence ended in a visible restart' };
  if (input.consistency >= 0.8) return { label: 'The Metronome', rationale: 'habits stayed steady across the year' };
  if (input.readingHours >= 50 && input.peakHour !== null && (input.peakHour >= 21 || input.peakHour < 4)) {
    return { label: 'Midnight Marginalia', rationale: 'substantial reading clustered late at night' };
  }
  if (input.readingHours >= 20 && input.peakHour !== null && input.peakHour >= 4 && input.peakHour <= 10) {
    return { label: 'Sunrise Scholar', rationale: 'reading clustered in the morning' };
  }
  if (input.longestLength >= 30) return { label: 'Streak Smith', rationale: 'a long chain was forged one day at a time' };
  return { label: 'Chaotic Good Archivist', rationale: 'the year was recorded honestly, uneven days included' };
}

/**
 * Build the annual Wrapped snapshot from the immutable event log. The function
 * is pure for a fixed input and generatedAt; callers that persist snapshots
 * should store the exact returned object rather than recomputing past years.
 */
export function recap(events: HabitEvent[], year: number, options: RecapOptions = {}): RecapSnapshot {
  if (!Number.isInteger(year) || year < 1900 || year > 2200) throw new Error('year must be an integer between 1900 and 2200');
  const timezone = options.timezone ?? DEFAULT_TIMEZONE;
  const rules = options.rules ?? DEFAULT_RULES;
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const now = options.now ?? new Date(Date.UTC(year, 11, 31, 23, 59, 59));
  const yearPrefix = `${year}-`;
  const yearEvents = events.filter((event) => event.day.startsWith(yearPrefix));
  const rows = evaluateHabitDays(events, rules, `${year}-01-01`, `${year}-12-31`, {
    timezone,
    now,
    variables: { reading_minutes: options.readingMinutesTarget ?? 30 },
  });

  const metDays = rows.filter((row) => row.met).length;
  const consistency = rows.length === 0 ? 0 : round(metDays / rows.length, 4);
  const perHabit = rules.map((rule) => {
    const habitRows = rows.filter((row) => row.habitId === rule.id);
    const met = habitRows.filter((row) => row.met).length;
    return { habitId: rule.id, metDays: met, totalDays: habitRows.length, consistency: round(met / habitRows.length, 4) };
  });
  const streak = longestStreak(rows);
  const month = bestMonth(rows);
  const worstWeek = toughestWeek(rows);
  const comebackRow = comeback(rows);
  const reading = readingStats(events, timezone, now, year);
  const booksFinished = yearEvents.filter((event) => event.type === 'finished_book').length;
  const external = externalStats(yearEvents);
  const externalTotal = Object.values(external).reduce((total, count) => total + count, 0);
  const persona = archetype({
    consistency,
    longestLength: streak.length,
    comebackGap: comebackRow.gapDays,
    readingHours: reading.hours,
    peakHour: reading.peakHour,
  });

  const snapshot: RecapSnapshot = {
    year,
    logic_version: options.logicVersion ?? RECAP_LOGIC_VERSION,
    generated_at: generatedAt,
    cards: [
      {
        id: 'consistency',
        kind: 'metric',
        title: 'Year-long consistency',
        value: consistency,
        unit: 'ratio',
        details: { metDays, totalHabitDays: rows.length, dayCount: 365, perHabit },
      },
      {
        id: 'longest_streak',
        kind: 'highlight',
        title: 'Longest streak',
        value: streak.length,
        unit: 'days',
        details: { habitId: streak.habitId, startDay: streak.startDay, endDay: streak.endDay },
      },
      {
        id: 'best_month',
        kind: 'highlight',
        title: 'Best month',
        value: month?.[0] ?? '',
        details: month ? { metDays: month[1].met, totalHabitDays: month[1].total, consistency: round(month[1].met / month[1].total, 4) } : {},
      },
      {
        id: 'toughest_week',
        kind: 'highlight',
        title: 'Toughest week',
        value: worstWeek.weekStart,
        details: {
          weekEnd: worstWeek.weekEnd,
          metDays: worstWeek.met,
          totalHabitDays: worstWeek.total,
          consistency: worstWeek.consistency,
        },
      },
      {
        id: 'comeback',
        kind: 'highlight',
        title: 'Comeback of the year',
        value: comebackRow.gapDays,
        unit: 'days away',
        details: {
          habitId: comebackRow.habitId,
          comebackDay: comebackRow.comebackDay,
          followingStreak: comebackRow.followingStreak,
        },
      },
      {
        id: 'reading',
        kind: 'metric',
        title: 'Reading hours',
        value: reading.hours,
        unit: 'hours',
        details: {
          minutes: reading.minutes,
          sessionCount: reading.sessionCount,
          peakHour: reading.peakHour,
          peakHourMinutes: reading.peakHourMinutes,
        },
      },
      {
        id: 'books_finished',
        kind: 'metric',
        title: 'Books finished',
        value: booksFinished,
        unit: 'books',
        details: {},
      },
      {
        id: 'cross_source',
        kind: 'metric',
        title: 'Cross-source signal',
        value: externalTotal,
        unit: 'events',
        details: external,
      },
      {
        id: 'archetype',
        kind: 'archetype',
        title: 'Your year in habits',
        value: persona.label,
        details: { rationale: persona.rationale },
      },
    ],
  };
  return deepFreeze(snapshot);
}
