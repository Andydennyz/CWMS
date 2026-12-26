import { ConvexError } from "convex/values";

/** The server's message when it sent one, otherwise the fallback. */
export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ConvexError && typeof error.data?.message === "string"
    ? error.data.message
    : fallback;
}
