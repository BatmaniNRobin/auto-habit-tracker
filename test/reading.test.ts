import { describe, expect, it } from 'vitest';
import { pairReadingEvents } from '../src/reading.js';
import { evaluateHabitDays } from '../src/rules.js';
import { SQLiteEventStore } from '../src/store.js';

const day = '2025-01-15';
const readRule = { id: 'read', when: 'sum(payload.minutes, type=reading) >= $reading_minutes' };

function readingStore(events: Array<{ type: string; ts: string }>): SQLiteEventStore {
  const db = new SQLiteEventStore(':memory:', 'America/New_York');
  events.forEach((event, index) => {
    db.insertEvent({ source: 'siri', type: event.type, ts: event.ts, dedupeKey: `reading-${index}` });
  });
  return db;
}

describe('reading pairing', () => {
  it('pairs start and stop into minutes and ignores replayed actions', () => {
    const db = readingStore([
      { type: 'reading_start', ts: '2025-01-15T15:00:00.000Z' },
      { type: 'reading_stop', ts: '2025-01-15T15:45:00.000Z' },
    ]);
    db.insertEvent({ source: 'siri', type: 'reading_start', ts: '2025-01-15T15:00:00.000Z', dedupeKey: 'reading-0' });
    db.insertEvent({ source: 'siri', type: 'reading_stop', ts: '2025-01-15T15:45:00.000Z', dedupeKey: 'reading-1' });
    expect(db.countEvents()).toBe(2);
    const [result] = evaluateHabitDays(db.listEvents(), [readRule], day, day, { variables: { reading_minutes: 30 } });
    expect(result.met).toBe(true);
    expect(result.details.readingMinutes).toBe(45);
    db.close();
  });

  it('a repeated start does not reset the active start', () => {
    const db = readingStore([
      { type: 'reading_start', ts: '2025-01-15T15:00:00.000Z' },
      { type: 'reading_start', ts: '2025-01-15T15:20:00.000Z' },
      { type: 'reading_stop', ts: '2025-01-15T15:45:00.000Z' },
    ]);
    const pairing = pairReadingEvents(db.listEvents());
    expect(pairing.repeatedStarts).toHaveLength(1);
    expect(pairing.sessions[0]?.minutes).toBe(45);
    db.close();
  });

  it('a start after three hours replaces a forgotten open start', () => {
    const db = readingStore([
      { type: 'reading_start', ts: '2025-01-15T12:00:00.000Z' },
      { type: 'reading_start', ts: '2025-01-15T15:30:00.000Z' },
      { type: 'reading_stop', ts: '2025-01-15T15:50:00.000Z' },
    ]);
    const pairing = pairReadingEvents(db.listEvents());
    expect(pairing.discardedStarts).toHaveLength(1);
    expect(pairing.repeatedStarts).toHaveLength(0);
    expect(pairing.sessions[0]?.minutes).toBe(20);
    db.close();
  });

  it('a stop with no start logs nothing', () => {
    const db = readingStore([{ type: 'reading_stop', ts: '2025-01-15T15:45:00.000Z' }]);
    const pairing = pairReadingEvents(db.listEvents());
    expect(pairing.unmatchedStops).toHaveLength(1);
    expect(pairing.sessions).toHaveLength(0);
    const [result] = evaluateHabitDays(db.listEvents(), [readRule], day, day, { variables: { reading_minutes: 30 } });
    expect(result.met).toBe(false);
    expect(result.details.readingMinutes).toBe(0);
    db.close();
  });

  it('keeps a session ending exactly at the three-hour boundary', () => {
    const db = readingStore([
      { type: 'reading_start', ts: '2025-01-15T12:00:00.000Z' },
      { type: 'reading_stop', ts: '2025-01-15T15:00:00.000Z' },
    ]);
    expect(pairReadingEvents(db.listEvents()).sessions[0]?.minutes).toBe(180);
    db.close();
  });

  it('discards a start left open longer than three hours', () => {
    const db = readingStore([
      { type: 'reading_start', ts: '2025-01-15T12:00:00.000Z' },
      { type: 'reading_stop', ts: '2025-01-15T16:01:00.000Z' },
    ]);
    const pairing = pairReadingEvents(db.listEvents());
    expect(pairing.discardedStarts).toHaveLength(1);
    expect(pairing.sessions).toHaveLength(0);
    db.close();
  });
});
