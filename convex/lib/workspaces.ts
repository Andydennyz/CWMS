import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { internal } from "../_generated/api";

export const TRIAL_DURATION_MS = 14 * 24 * 60 * 60 * 1000;

export async function createWorkspace(
  ctx: MutationCtx,
  input: {
    name: string;
    ownerEmail?: string;
    createdByUserId?: Id<"users">;
  },
) {
  const baseSlug =
    input.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "workspace";
  let slug = baseSlug;
  let suffix = 2;

  while (
    await ctx.db
      .query("workspaces")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .first()
  ) {
    slug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  const now = new Date().toISOString();
  const createdAt = Date.parse(now);
  const workspaceId = await ctx.db.insert("workspaces", {
    name: input.name.trim(),
    slug,
    ownerEmail: input.ownerEmail?.trim().toLowerCase() || undefined,
    status: "active",
    trialStartedAt: createdAt,
    trialEndsAt: createdAt + TRIAL_DURATION_MS,
    subscriptionStatus: "trial",
    createdAt: now,
    updatedAt: now,
    createdByUserId: input.createdByUserId,
  });
  await ctx.scheduler.runAt(
    createdAt + TRIAL_DURATION_MS,
    internal.subscriptions.expireWorkspace,
    {
      workspaceId,
      expectedExpiryAt: createdAt + TRIAL_DURATION_MS,
    },
  );
  return workspaceId;
}
