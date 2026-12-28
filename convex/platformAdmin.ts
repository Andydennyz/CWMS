import { query, type QueryCtx } from "./_generated/server";
import { fail } from "./lib/errors";

const PLATFORM_ADMIN_EMAILS = new Set([
  "andywesonga@gmail.com",
  "andywesonga43@gmail.com",
]);

type AuthIdentity = {
  email?: string;
  emailVerified?: boolean;
};

function platformAdminEmail(identity: AuthIdentity | null): string | null {
  if (!identity || identity.emailVerified !== true || !identity.email) return null;
  const email = identity.email.trim().toLowerCase();
  return PLATFORM_ADMIN_EMAILS.has(email) ? email : null;
}

export async function requirePlatformAdmin(
  ctx: Pick<QueryCtx, "auth">,
): Promise<{ email: string }> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) fail("UNAUTHENTICATED", "Please sign in");

  const email = platformAdminEmail(identity);
  if (!email) fail("FORBIDDEN", "You are not a platform administrator");

  return { email };
}

export const getSession = query({
  args: {},
  handler: async (ctx) => requirePlatformAdmin(ctx),
});
