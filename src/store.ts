import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { EventInput, HabitEvent, JsonObject } from './events.js';
import { normalizeEvent } from './events.js';
import type { HabitDay, HabitRule, EvaluateOptions } from './rules.js';
import { evaluateHabitDays } from './rules.js';
import { DEFAULT_TIMEZONE } from './time.js';

export interface InsertResult {
  event: HabitEvent;
  inserted: boolean;
}

interface EventRow {
  id: string;
  source: string;
  type: string;
  ts: string;
  day: string;
  win: string | null;
  payload: string;
  dedupe_key: string;
}

interface HabitDayRow {
  habit_id: string;
  day: string;
  met: number;
  progress: number;
  value: number;
  details: string;
}

function eventFromRow(row: EventRow): HabitEvent {
  return {
    id: row.id,
    source: row.source,
    type: row.type,
    ts: row.ts,
    day: row.day,
    win: row.win === 'morning' || row.win === 'evening' ? row.win : null,
    payload: JSON.parse(row.payload) as JsonObject,
    dedupeKey: row.dedupe_key,
  };
}

function habitDayFromRow(row: HabitDayRow): HabitDay {
  return {
    habitId: row.habit_id,
    day: row.day,
    met: row.met === 1,
    progress: row.progress,
    value: row.value,
    details: JSON.parse(row.details) as Record<string, unknown>,
  };
}

/**
 * SQLite implementation of the shared event schema. ts is stored as an ISO UTC
 * instant; day remains the server-computed logical day from the shared schema.
 */
export class SQLiteEventStore {
  private readonly db: DatabaseSync;

  constructor(path = process.env.SQLITE_PATH ?? ':memory:', private readonly timezone = process.env.TZ ?? DEFAULT_TIMEZONE) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        type TEXT NOT NULL,
        ts TEXT NOT NULL,
        day TEXT NOT NULL,
        win TEXT,
        payload TEXT NOT NULL DEFAULT '{}',
        dedupe_key TEXT NOT NULL UNIQUE
      );
      CREATE INDEX IF NOT EXISTS events_day_idx ON events(day);
      CREATE INDEX IF NOT EXISTS events_type_ts_idx ON events(type, ts);
      CREATE TABLE IF NOT EXISTS habit_days (
        habit_id TEXT NOT NULL,
        day TEXT NOT NULL,
        met INTEGER NOT NULL,
        progress REAL NOT NULL,
        value REAL NOT NULL,
        details TEXT NOT NULL DEFAULT '{}',
        PRIMARY KEY (habit_id, day)
      );
    `);
  }

  insertEvent(input: EventInput): InsertResult {
    const normalized = normalizeEvent(input, this.timezone);
    const existingRow = this.db
      .prepare('SELECT * FROM events WHERE dedupe_key = ?')
      .get(normalized.dedupeKey) as EventRow | undefined;
    if (existingRow) return { event: eventFromRow(existingRow), inserted: false };

    const event: HabitEvent = { id: randomUUID(), ...normalized };
    this.db
      .prepare('INSERT INTO events (id, source, type, ts, day, win, payload, dedupe_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(event.id, event.source, event.type, event.ts, event.day, event.win, JSON.stringify(event.payload), event.dedupeKey);
    return { event, inserted: true };
  }

  listEvents(): HabitEvent[] {
    const rows = this.db.prepare('SELECT * FROM events ORDER BY ts, id').all() as unknown as EventRow[];
    return rows.map(eventFromRow);
  }

  countEvents(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM events').get() as { count: number };
    return row.count;
  }

  evaluateAndStore(rules: HabitRule[], from: string, to: string, options: EvaluateOptions = {}): HabitDay[] {
    const rows = evaluateHabitDays(this.listEvents(), rules, from, to, { timezone: this.timezone, ...options });
    const upsert = this.db.prepare(`
      INSERT INTO habit_days (habit_id, day, met, progress, value, details) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (habit_id, day) DO UPDATE SET
        met = excluded.met,
        progress = excluded.progress,
        value = excluded.value,
        details = excluded.details
    `);
    for (const row of rows) {
      upsert.run(row.habitId, row.day, row.met ? 1 : 0, row.progress, row.value, JSON.stringify(row.details));
    }
    return rows;
  }

  habitDays(habitId: string, from: string, to: string): HabitDay[] {
    const rows = this.db
      .prepare('SELECT * FROM habit_days WHERE habit_id = ? AND day >= ? AND day <= ? ORDER BY day')
      .all(habitId, from, to) as unknown as HabitDayRow[];
    return rows.map(habitDayFromRow);
  }

  close(): void {
    this.db.close();
  }
}
