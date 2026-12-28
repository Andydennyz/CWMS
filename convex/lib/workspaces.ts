import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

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
  return await ctx.db.insert("workspaces", {
    name: input.name.trim(),
    slug,
    ownerEmail: input.ownerEmail?.trim().toLowerCase() || undefined,
    status: "active",
    createdAt: now,
    updatedAt: now,
    createdByUserId: input.createdByUserId,
  });
}
