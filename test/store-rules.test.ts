import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadRulesYaml } from '../src/rules.js';
import { SQLiteEventStore } from '../src/store.js';

const day = '2025-01-15';

function store(): SQLiteEventStore {
  return new SQLiteEventStore(':memory:', 'America/New_York');
}

describe('SQLite event store and YAML rule evaluation', () => {
  it('never double counts replayed events and stores idempotent habit_days', () => {
    const db = store();
    const morning = { source: 'siri', type: 'brush', ts: '2025-01-15T13:00:00.000Z', dedupeKey: 'brush-morning-1' };
    const evening = { source: 'siri', type: 'brush', ts: '2025-01-16T02:00:00.000Z', dedupeKey: 'brush-evening-1' };
    expect(db.insertEvent(morning).inserted).toBe(true);
    expect(db.insertEvent(morning).inserted).toBe(false);
    expect(db.insertEvent(evening).inserted).toBe(true);
    expect(db.insertEvent(evening).inserted).toBe(false);
    expect(db.countEvents()).toBe(2);

    const rules = loadRulesYaml(readFileSync('config/habits.yml', 'utf8'));
    const first = db.evaluateAndStore(rules, day, day, { variables: { reading_minutes: 30 } });
    const second = db.evaluateAndStore(rules, day, day, { variables: { reading_minutes: 30 } });
    expect(first).toEqual(second);
    const brushed = db.habitDays('brushed', day, day);
    expect(brushed).toHaveLength(1);
    expect(brushed[0]).toMatchObject({ met: true, progress: 1, details: { windowsMet: 2 } });
    db.close();
  });

  it('canonical dedupe keys enforce habit/window/day semantics', () => {
    const db = store();
    const first = db.insertEvent({ source: 'ha', type: 'brush', ts: '2025-01-15T13:00:00.000Z' });
    const duplicateSameWindow = db.insertEvent({ source: 'ha', type: 'brush', ts: '2025-01-15T14:00:00.000Z' });
    const otherWindow = db.insertEvent({ source: 'ha', type: 'brush', ts: '2025-01-16T02:00:00.000Z' });
    expect(first.inserted).toBe(true);
    expect(duplicateSameWindow.inserted).toBe(false);
    expect(otherWindow.inserted).toBe(true);
    expect(db.countEvents()).toBe(2);
    db.close();
  });

  it('canonical reading dedupe keys use action and 10-minute bucket', () => {
    const db = store();
    expect(db.insertEvent({ source: 'siri', type: 'reading_start', ts: '2025-01-15T15:00:00.000Z' }).inserted).toBe(true);
    expect(db.insertEvent({ source: 'siri', type: 'reading_start', ts: '2025-01-15T15:05:00.000Z' }).inserted).toBe(false);
    expect(db.insertEvent({ source: 'siri', type: 'reading_start', ts: '2025-01-15T15:12:00.000Z' }).inserted).toBe(true);
    expect(db.countEvents()).toBe(2);
    db.close();
  });

  it('reports half credit when only one brushing window is met', () => {
    const db = store();
    db.insertEvent({ source: 'siri', type: 'brush', ts: '2025-01-15T13:00:00.000Z', dedupeKey: 'morning-only' });
    const rules = loadRulesYaml(readFileSync('config/habits.yml', 'utf8'));
    const rows = db.evaluateAndStore(rules, day, day, { variables: { reading_minutes: 30 } });
    expect(rows.find((row) => row.habitId === 'brushed')).toMatchObject({ met: false, progress: 0.5 });
    db.close();
  });

  it('evaluates count-based YAML rules', () => {
    const db = store();
    for (let index = 0; index < 20; index += 1) {
      db.insertEvent({
        source: 'polyglot',
        type: 'review',
        ts: `2025-01-15T${String(10 + Math.floor(index / 60)).padStart(2, '0')}:${String(index % 60).padStart(2, '0')}:00.000Z`,
        dedupeKey: `review-${index}`,
      });
    }
    const [result] = db.evaluateAndStore(
      [{ id: 'studied_spanish', when: 'count(source=polyglot, type=review) >= 20' }],
      day,
      day,
    );
    expect(result).toMatchObject({ habitId: 'studied_spanish', met: true, progress: 1 });
    db.close();
  });
});
