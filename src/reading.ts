import type { HabitEvent } from './events.js';

export interface ReadingSession {
  startTs: string;
  stopTs: string;
  minutes: number;
}

export interface ReadingPairing {
  sessions: ReadingSession[];
  repeatedStarts: HabitEvent[];
  unmatchedStops: HabitEvent[];
  discardedStarts: HabitEvent[];
  activeStart?: HabitEvent;
}

const MAX_OPEN_MS = 3 * 60 * 60 * 1000;

function time(event: HabitEvent): number {
  return new Date(event.ts).getTime();
}

/** Pair reading_start/reading_stop events without mutating the event log. */
export function pairReadingEvents(events: HabitEvent[], now = new Date()): ReadingPairing {
  const actions = events
    .filter((event) => event.type === 'reading_start' || event.type === 'reading_stop')
    .sort((a, b) => time(a) - time(b));
  const result: ReadingPairing = { sessions: [], repeatedStarts: [], unmatchedStops: [], discardedStarts: [] };
  let open: HabitEvent | undefined;

  for (const event of actions) {
    if (event.type === 'reading_start') {
      if (open && time(event) - time(open) > MAX_OPEN_MS) {
        result.discardedStarts.push(open);
        open = undefined;
      }
      if (open) result.repeatedStarts.push(event);
      else open = event;
      continue;
    }
    if (!open) {
      result.unmatchedStops.push(event);
      continue;
    }
    const durationMs = time(event) - time(open);
    if (durationMs <= MAX_OPEN_MS && durationMs >= 0) {
      result.sessions.push({ startTs: open.ts, stopTs: event.ts, minutes: durationMs / 60_000 });
    } else {
      result.discardedStarts.push(open);
    }
    open = undefined;
  }

  if (open) {
    if (now.getTime() - time(open) > MAX_OPEN_MS) result.discardedStarts.push(open);
    else result.activeStart = open;
  }
  return result;
}
