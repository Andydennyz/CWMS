import { BUSINESS_TIMEZONE } from "@/convex/shared/time.ts";

const dateTime = new Intl.DateTimeFormat("en-KE", {
  timeZone: BUSINESS_TIMEZONE,
  dateStyle: "medium",
  timeStyle: "short",
});
const date = new Intl.DateTimeFormat("en-KE", {
  timeZone: BUSINESS_TIMEZONE,
  dateStyle: "medium",
});
const shortDay = new Intl.DateTimeFormat("en-KE", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
});

export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  return `${Math.floor(total / 60)} h ${total % 60} min`;
}

export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
export const formatDate = (iso: string) => date.format(new Date(iso));
/** For YYYY-MM-DD calendar days, which must not shift with the timezone. */
export const formatDay = (day: string) => shortDay.format(new Date(`${day}T00:00:00Z`));
