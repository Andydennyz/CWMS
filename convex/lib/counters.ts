import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { businessDay } from "../shared/time";

export async function readCounter(
  ctx: QueryCtx,
  key: string,
  workspaceId?: Id<"workspaces">,
): Promise<number> {
  const row = workspaceId
    ? await ctx.db
        .query("counters")
        .withIndex("by_workspaceId_and_key", (q) =>
          q.eq("workspaceId", workspaceId).eq("key", key),
        )
        .unique()
    : await ctx.db
        .query("counters")
        .withIndex("by_key", (q) => q.eq("key", key))
        .unique();
  return row?.value ?? 0;
}

export async function bumpCounter(
  ctx: MutationCtx,
  key: string,
  delta: number,
  workspaceId?: Id<"workspaces">,
): Promise<number> {
  const row = workspaceId
    ? await ctx.db
        .query("counters")
        .withIndex("by_workspaceId_and_key", (q) =>
          q.eq("workspaceId", workspaceId).eq("key", key),
        )
        .unique()
    : await ctx.db
        .query("counters")
        .withIndex("by_key", (q) => q.eq("key", key))
        .unique();
  const value = (row?.value ?? 0) + delta;
  if (row) await ctx.db.patch("counters", row._id, { value });
  else await ctx.db.insert("counters", { key, value, workspaceId });
  return value;
}

/** Human readable record numbers such as CUS-00001. */
export async function nextNumber(
  ctx: MutationCtx,
  prefix: "CAR" | "CPO" | "CUS" | "EMP" | "PO" | "WSH" | "RCT",
  workspaceId?: Id<"workspaces">,
): Promise<string> {
  const value = await bumpCounter(
    ctx,
    `sequence:${prefix}`,
    1,
    workspaceId,
  );
  return `${prefix}-${String(value).padStart(5, "0")}`;
}

export const customerTotalKey = (scope: string) => `customers:${scope}`;
export const customerCategoryKey = (scope: string, category: string) =>
  `customers:${scope}:${category}`;

export type Metric = Doc<"dailyStats">["metric"];

async function bumpDay(
  ctx: MutationCtx,
  metric: Metric,
  scope: string,
  day: string,
  delta: number,
  workspaceId?: Id<"workspaces">,
) {
  const row = workspaceId
    ? await ctx.db
        .query("dailyStats")
        .withIndex("by_workspaceId_and_metric_and_scope_and_day", (q) =>
          q
            .eq("workspaceId", workspaceId)
            .eq("metric", metric)
            .eq("scope", scope)
            .eq("day", day),
        )
        .unique()
    : await ctx.db
        .query("dailyStats")
        .withIndex("by_metric_and_scope_and_day", (q) =>
          q.eq("metric", metric).eq("scope", scope).eq("day", day),
        )
        .unique();
  if (row) await ctx.db.patch("dailyStats", row._id, { value: row.value + delta });
  else
    await ctx.db.insert("dailyStats", {
      metric,
      scope,
      day,
      value: delta,
      workspaceId,
    });
}

/** Adds to a daily total for the branch and for the whole business. */
export async function recordDay(
  ctx: MutationCtx,
  metric: Metric,
  branchId: Id<"branches">,
  day: string,
  delta: number,
) {
  const branch = await ctx.db.get("branches", branchId);
  for (const scope of ["all", branchId]) {
    await bumpDay(ctx, metric, scope, day, delta, branch?.workspaceId);
  }
}

export const washOwingKey = (scope: string) => `washOwing:${scope}`;

/**
 * Keeps dashboard totals in step with a customer record. Call with -1 for the
 * old record and +1 for the new one when branch or category changes.
 */
export async function countCustomer(
  ctx: MutationCtx,
  customer: Pick<
    Doc<"customers">,
    "branchId" | "category" | "registeredAt" | "workspaceId"
  >,
  delta: 1 | -1,
) {
  const day = businessDay(new Date(customer.registeredAt));
  for (const scope of ["all", customer.branchId]) {
    await bumpCounter(
      ctx,
      customerTotalKey(scope),
      delta,
      customer.workspaceId,
    );
    await bumpCounter(
      ctx,
      customerCategoryKey(scope, customer.category),
      delta,
      customer.workspaceId,
    );
    await bumpDay(ctx, "newCustomers", scope, day, delta, customer.workspaceId);
  }
}
