import { ConvexError } from "convex/values";

type ErrorCode =
  | "UNAUTHENTICATED"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "BAD_REQUEST"
  | "CONFLICT";

export function fail(code: ErrorCode, message: string): never {
  throw new ConvexError({ code, message });
}

/** Trims, and rejects values outside the allowed length. */
export function requireText(value: string, label: string, max = 120): string {
  const text = value.trim();
  if (!text) fail("BAD_REQUEST", `${label} is required`);
  if (text.length > max) fail("BAD_REQUEST", `${label} is too long`);
  return text;
}

export function optionalText(
  value: string | undefined,
  label: string,
  max = 200,
): string | undefined {
  const text = value?.trim();
  if (!text) return undefined;
  if (text.length > max) fail("BAD_REQUEST", `${label} is too long`);
  return text;
}
