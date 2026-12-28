import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { businessDay } from "../shared/time";

export async function readCounter(ctx: QueryCtx, key: string): Promise<number> {
  const row = await ctx.db
    .query("counters")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
  return row?.value ?? 0;
}

export async function bumpCounter(
  ctx: MutationCtx,
  key: string,
  delta: number,
): Promise<number> {
  const row = await ctx.db
    .query("counters")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
  const value = (row?.value ?? 0) + delta;
  if (row) await ctx.db.patch("counters", row._id, { value });
  else await ctx.db.insert("counters", { key, value });
  return value;
}

/** Human readable record numbers such as CUS-00001. */
export async function nextNumber(
  ctx: MutationCtx,
  prefix: "CAR" | "CPO" | "CUS" | "EMP" | "PO" | "WSH" | "RCT",
): Promise<string> {
  const value = await bumpCounter(ctx, `sequence:${prefix}`, 1);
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
) {
  const row = await ctx.db
    .query("dailyStats")
    .withIndex("by_metric_and_scope_and_day", (q) =>
      q.eq("metric", metric).eq("scope", scope).eq("day", day),
    )
    .unique();
  if (row) await ctx.db.patch("dailyStats", row._id, { value: row.value + delta });
  else await ctx.db.insert("dailyStats", { metric, scope, day, value: delta });
}

/** Adds to a daily total for the branch and for the whole business. */
export async function recordDay(
  ctx: MutationCtx,
  metric: Metric,
  branchId: string,
  day: string,
  delta: number,
) {
  for (const scope of ["all", branchId]) await bumpDay(ctx, metric, scope, day, delta);
}

export const washOwingKey = (scope: string) => `washOwing:${scope}`;

/**
 * Keeps dashboard totals in step with a customer record. Call with -1 for the
 * old record and +1 for the new one when branch or category changes.
 */
export async function countCustomer(
  ctx: MutationCtx,
  customer: Pick<Doc<"customers">, "branchId" | "category" | "registeredAt">,
  delta: 1 | -1,
) {
  const day = businessDay(new Date(customer.registeredAt));
  for (const scope of ["all", customer.branchId]) {
    await bumpCounter(ctx, customerTotalKey(scope), delta);
    await bumpCounter(ctx, customerCategoryKey(scope, customer.category), delta);
    await bumpDay(ctx, "newCustomers", scope, day, delta);
  }
}
