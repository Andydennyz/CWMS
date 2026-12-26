import { addDays } from "@/convex/shared/time.ts";

export const RANGE_PRESETS = {
  today: "Today",
  yesterday: "Yesterday",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  custom: "Custom range",
} as const;

export type RangePreset = keyof typeof RANGE_PRESETS;

export function isRangePreset(value: string): value is RangePreset {
  return value in RANGE_PRESETS;
}

/** Inclusive YYYY-MM-DD bounds. `today` is the Nairobi calendar day. */
export function resolveRange(
  preset: RangePreset,
  today: string,
  custom: { from?: string; to?: string } = {},
): { from: string; to: string } {
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "yesterday":
      return { from: addDays(today, -1), to: addDays(today, -1) };
    case "7d":
      return { from: addDays(today, -6), to: today };
    case "30d":
      return { from: addDays(today, -29), to: today };
    case "90d":
      return { from: addDays(today, -89), to: today };
    case "custom": {
      const to = custom.to ?? today;
      const from = custom.from ?? addDays(to, -29);
      const [start, end] = from <= to ? [from, to] : [to, from];
      // The dashboard serves at most one year per request.
      const earliest = addDays(end, -365);
      return { from: start < earliest ? earliest : start, to: end };
    }
  }
}
