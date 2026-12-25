import { describe, expect, it } from 'vitest';
import { normalizeEvent, type HabitEvent } from '../src/events.js';
import { recap, RECAP_LOGIC_VERSION } from '../src/recap.js';
import type { HabitRule } from '../src/rules.js';

const rules: HabitRule[] = [
  {
    id: 'brushed',
    when: 'exists(type=brush, win=morning) and exists(type=brush, win=evening)',
    partial: 'windows_met / 2',
  },
  { id: 'flossed', when: 'exists(type=floss)' },
  { id: 'vitamins', when: 'exists(type=vitamins)' },
  { id: 'read', when: 'sum(payload.minutes, type=reading) >= $reading_minutes' },
];

let sequence = 0;
function event(type: string, ts: string, payload: Record<string, unknown> = {}, source = 'test'): HabitEvent {
  sequence += 1;
  return { id: `event-${sequence}`, ...normalizeEvent({ source, type, ts, payload, dedupeKey: `test-${sequence}` }) };
}

function fullDay(day: string): HabitEvent[] {
  return [
    event('brush', `${day}T13:00:00.000Z`),
    event('brush', `${day}T23:30:00.000Z`),
    event('floss', `${day}T23:35:00.000Z`),
    event('vitamins', `${day}T13:05:00.000Z`),
    event('reading_start', `${day}T15:00:00.000Z`),
    event('reading_stop', `${day}T16:00:00.000Z`),
  ];
}

function fixture(): HabitEvent[] {
  return [
    ...fullDay('2025-01-10'),
    ...fullDay('2025-01-11'),
    event('finished_book', '2025-02-02T18:00:00.000Z', { title: 'Synthetic Book' }),
    event('lifted', '2025-03-03T18:00:00.000Z'),
    event('brush', '2024-12-31T13:00:00.000Z'),
  ];
}

function card(snapshot: ReturnType<typeof recap>, id: string) {
  const found = snapshot.cards.find((item) => item.id === id);
  expect(found, `missing card ${id}`).toBeDefined();
  return found!;
}

describe('annual Wrapped recap', () => {
  it('is deterministic for fixed input and generation time', () => {
    const options = { generatedAt: '2026-01-01T05:00:00.000Z', rules, now: new Date('2026-01-01T00:00:00.000Z') };
    expect(recap(fixture(), 2025, options)).toEqual(recap(fixture(), 2025, options));
  });

  it('produces the required stable card set with expected core metrics', () => {
    const snapshot = recap(fixture(), 2025, {
      generatedAt: '2026-01-01T05:00:00.000Z',
      rules,
      now: new Date('2026-01-01T00:00:00.000Z'),
    });
    expect(snapshot).toMatchObject({ year: 2025, logic_version: RECAP_LOGIC_VERSION, generated_at: '2026-01-01T05:00:00.000Z' });
    expect(snapshot.cards.map((item) => item.id)).toEqual([
      'consistency',
      'longest_streak',
      'best_month',
      'toughest_week',
      'comeback',
      'reading',
      'books_finished',
      'cross_source',
      'archetype',
    ]);
    expect(card(snapshot, 'longest_streak')).toMatchObject({ value: 2, details: { startDay: '2025-01-10', endDay: '2025-01-11' } });
    expect(card(snapshot, 'best_month')).toMatchObject({ value: '2025-01' });
    expect(card(snapshot, 'reading')).toMatchObject({ value: 2, details: { minutes: 120, sessionCount: 2, peakHour: 10 } });
    expect(card(snapshot, 'books_finished')).toMatchObject({ value: 1 });
    expect(card(snapshot, 'cross_source').details).toMatchObject({ lifted: 1, protein_goal: 0, shipped_code: 0, polyglot_reviews: 0 });
  });

  it('freezes the returned snapshot and ignores adjacent years', () => {
    const snapshot = recap(fixture(), 2025, { generatedAt: '2026-01-01T05:00:00.000Z', rules });
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.cards)).toBe(true);
    expect(card(snapshot, 'longest_streak').details.startDay).toBe('2025-01-10');
    expect(JSON.stringify(snapshot)).not.toContain('2024-12-31');
  });

  it('counts a reading session that starts in the prior year and stops in the recap year', () => {
    const crossYear = [
      event('reading_start', '2025-01-01T08:30:00.000Z'),
      event('reading_stop', '2025-01-01T10:00:00.000Z'),
    ];
    const snapshot = recap(crossYear, 2025, {
      generatedAt: '2026-01-01T05:00:00.000Z',
      rules,
      now: new Date('2026-01-01T00:00:00.000Z'),
    });
    expect(card(snapshot, 'reading')).toMatchObject({ value: 1.5, details: { minutes: 90, sessionCount: 1 } });
  });

  it('validates the year', () => {
    expect(() => recap([], 0)).toThrow(/year/);
  });
});
