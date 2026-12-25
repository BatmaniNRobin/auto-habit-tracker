export const DEFAULT_TIMEZONE = 'America/New_York';
export const LOGICAL_DAY_ROLLOVER_HOUR = 4;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timezone: string): Intl.DateTimeFormat {
  let cached = formatters.get(timezone);
  if (!cached) {
    cached = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timezone, cached);
  }
  return cached;
}

function asDate(ts: string | Date): Date {
  const date = typeof ts === 'string' ? new Date(ts) : ts;
  if (Number.isNaN(date.getTime())) throw new Error(`invalid timestamp: ${String(ts)}`);
  return date;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function localDateTimeParts(ts: string | Date, timezone = DEFAULT_TIMEZONE) {
  const values: Record<string, number> = {};
  for (const part of formatter(timezone).formatToParts(asDate(ts))) {
    if (part.type !== 'literal') values[part.type] = Number(part.value);
  }
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
    date: `${values.year}-${pad(values.month)}-${pad(values.day)}`,
  };
}

export function addDays(day: string, amount: number): string {
  const [year, month, date] = day.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, date + amount));
  return `${utc.getUTCFullYear()}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}`;
}

/** Logical date using the build-guide 04:00 local-time rollover. */
export function logicalDay(ts: string | Date, timezone = DEFAULT_TIMEZONE): string {
  const local = localDateTimeParts(ts, timezone);
  return local.hour < LOGICAL_DAY_ROLLOVER_HOUR ? addDays(local.date, -1) : local.date;
}

/** Brushing morning is 04:00 through 13:59 local; every other time is evening. */
export function brushingWindow(ts: string | Date, timezone = DEFAULT_TIMEZONE): 'morning' | 'evening' {
  const local = localDateTimeParts(ts, timezone);
  const minuteOfDay = local.hour * 60 + local.minute;
  return minuteOfDay >= 4 * 60 && minuteOfDay < 14 * 60 ? 'morning' : 'evening';
}

export function eachDay(from: string, to: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    throw new Error('days must use YYYY-MM-DD');
  }
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}
