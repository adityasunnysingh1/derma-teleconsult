// MVP locks scheduling to Asia/Kolkata (UTC+05:30, no DST). We do calendar math by
// treating IST wall-clock as a pseudo-UTC instant, then shifting by the fixed offset.
//
// INVARIANT:
//   timestamptz columns  -> real instants (istDayStartUtc / istInstant)
//   @db.Date columns     -> UTC midnight of the calendar date (utcDateOnly),
//                           compared via toISOString().slice(0, 10)
export const IST_OFFSET_MINUTES = 330;
export const DEFAULT_TIMEZONE = 'Asia/Kolkata';
const DAY_MS = 86_400_000;

function parts(dateStr: string): [number, number, number] {
  const p = dateStr.split('-');
  return [Number(p[0]), Number(p[1]), Number(p[2])];
}

// Real UTC instant of IST midnight for the given IST calendar date.
export function istDayStartUtc(dateStr: string): Date {
  const [y, m, d] = parts(dateStr);
  return new Date(Date.UTC(y, m - 1, d) - IST_OFFSET_MINUTES * 60_000);
}

// Pure calendar date for @db.Date columns (no timezone shift).
export function utcDateOnly(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

export function istDateStr(instant: Date): string {
  return new Date(instant.getTime() + IST_OFFSET_MINUTES * 60_000).toISOString().slice(0, 10);
}

export function istTodayStr(): string {
  return istDateStr(new Date());
}

export function istDateStrOffset(days: number): string {
  const todayStart = istDayStartUtc(istTodayStr());
  return istDateStr(new Date(todayStart.getTime() + days * DAY_MS));
}

export function istDayOfWeek(dateStr: string): number {
  const [y, m, d] = parts(dateStr);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function istInstant(dateStr: string, minutesFromMidnight: number): Date {
  return new Date(istDayStartUtc(dateStr).getTime() + minutesFromMidnight * 60_000);
}