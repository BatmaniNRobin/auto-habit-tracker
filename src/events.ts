import { brushingWindow, logicalDay, DEFAULT_TIMEZONE } from './time.js';

export type JsonObject = Record<string, unknown>;

export interface EventInput {
  source: string;
  type: string;
  ts: string | Date;
  payload?: JsonObject;
  dedupeKey?: string;
}

export interface HabitEvent {
  id: string;
  source: string;
  type: string;
  ts: string;
  day: string;
  win: 'morning' | 'evening' | null;
  payload: JsonObject;
  dedupeKey: string;
}

function iso(ts: string | Date): string {
  const date = typeof ts === 'string' ? new Date(ts) : ts;
  if (Number.isNaN(date.getTime())) throw new Error(`invalid timestamp: ${String(ts)}`);
  return date.toISOString();
}

/**
 * Canonical dedupe keys implement the shared contract: non-reading events are
 * unique per habit/window/logical day, while reading actions use a 10-minute bucket.
 */
export function canonicalDedupeKey(type: string, ts: string | Date, day: string, win: string | null): string {
  if (type === 'reading_start' || type === 'reading_stop') {
    const bucket = Math.floor(new Date(iso(ts)).getTime() / 600_000);
    return `canonical:${type}:${bucket}`;
  }
  return `canonical:${type}:${win ?? 'day'}:${day}`;
}

export function normalizeEvent(input: EventInput, timezone = DEFAULT_TIMEZONE): Omit<HabitEvent, 'id'> {
  if (!input.source.trim() || !input.type.trim()) throw new Error('event source and type are required');
  const timestamp = iso(input.ts);
  const day = logicalDay(timestamp, timezone);
  const win = input.type === 'brush' ? brushingWindow(timestamp, timezone) : null;
  return {
    source: input.source,
    type: input.type,
    ts: timestamp,
    day,
    win,
    payload: input.payload ?? {},
    dedupeKey: input.dedupeKey ?? canonicalDedupeKey(input.type, timestamp, day, win),
  };
}
