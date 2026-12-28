export const BUSINESS_TIMEZONE = "Africa/Nairobi";

// Nairobi is UTC+3 all year (no daylight saving), so a fixed offset is exact.
const OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Calendar day (YYYY-MM-DD) of an instant, as seen in Nairobi. */
export function businessDay(date: Date): string {
  return new Date(date.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

/** UTC timestamp bounds for inclusive calendar dates in the business timezone. */
export function businessTimeRangeBounds(
  from: string,
  to: string,
): { from: string; to: string } {
  return {
    from: new Date(
      Date.parse(`${from}T00:00:00.000Z`) - OFFSET_MS,
    ).toISOString(),
    to: new Date(
      Date.parse(`${to}T23:59:59.999Z`) - OFFSET_MS,
    ).toISOString(),
  };
}

export function addDays(day: string, amount: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + amount * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

export function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

/** Number of days in an inclusive range. */
export function rangeLength(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;
}
