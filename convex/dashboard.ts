import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { query, type QueryCtx } from "./_generated/server";
import { branchScope, requirePermission } from "./lib/access";
import {
  customerCategoryKey,
  customerTotalKey,
  readCounter,
  washOwingKey,
  type Metric,
} from "./lib/counters";
import { fail } from "./lib/errors";
import { CUSTOMER_CATEGORIES } from "./shared/customers";
import { addDays, businessDay, isDay, rangeLength } from "./shared/time";

async function dailyRows(
  ctx: QueryCtx,
  metric: Metric,
  scope: string,
  from: string,
  to: string,
  workspaceId?: Id<"workspaces">,
) {
  return workspaceId
    ? await ctx.db
        .query("dailyStats")
        .withIndex("by_workspaceId_and_metric_and_scope_and_day", (q) =>
          q
            .eq("workspaceId", workspaceId)
            .eq("metric", metric)
            .eq("scope", scope)
            .gte("day", from)
            .lte("day", to),
        )
        .take(400)
    : await ctx.db
        .query("dailyStats")
        .withIndex("by_metric_and_scope_and_day", (q) =>
          q.eq("metric", metric).eq("scope", scope).gte("day", from).lte("day", to),
        )
        .take(400);
}

const sum = (rows: Array<{ value: number }>) => rows.reduce((total, row) => total + row.value, 0);

async function washFigures(
  ctx: QueryCtx,
  scope: string,
  days: string[],
  previous: { from: string; to: string },
  workspaceId?: Id<"workspaces">,
) {
  const from = days[0];
  const to = days[days.length - 1];
  const revenue = await dailyRows(ctx, "washRevenueCents", scope, from, to, workspaceId);
  const byDay = new Map(revenue.map((row) => [row.day, row.value]));
  const today = businessDay(new Date());
  return {
    revenueCents: sum(revenue),
    previousRevenueCents: sum(
      await dailyRows(ctx, "washRevenueCents", scope, previous.from, previous.to, workspaceId),
    ),
    todayRevenueCents: sum(await dailyRows(ctx, "washRevenueCents", scope, today, today, workspaceId)),
    checkedIn: sum(await dailyRows(ctx, "washJobs", scope, from, to, workspaceId)),
    completed: sum(await dailyRows(ctx, "washCompleted", scope, from, to, workspaceId)),
    owingCents: await readCounter(ctx, washOwingKey(scope), workspaceId),
    trend: days.map((day) => ({ day, revenueCents: byDay.get(day) ?? 0 })),
  };
}

export const overview = query({
  args: {
    branchId: v.optional(v.id("branches")),
    from: v.string(),
    to: v.string(),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "dashboard.view");
    const branchId = branchScope(staff, args.branchId);
    const scope = branchId ?? "all";
    if (!isDay(args.from) || !isDay(args.to) || args.from > args.to) {
      fail("BAD_REQUEST", "Choose a valid date range");
    }
    const length = rangeLength(args.from, args.to);
    if (length > 366) fail("BAD_REQUEST", "Choose a range of one year or less");

    const before = { from: addDays(args.from, -length), to: addDays(args.from, -1) };
    const current = await dailyRows(
      ctx,
      "newCustomers",
      scope,
      args.from,
      args.to,
      staff.employee.workspaceId,
    );
    const previous = await dailyRows(
      ctx,
      "newCustomers",
      scope,
      before.from,
      before.to,
      staff.employee.workspaceId,
    );
    const byDay = new Map(current.map((row) => [row.day, row.value]));
    const days = Array.from({ length }, (_, index) => addDays(args.from, index));
    const trend = days.map((day) => ({ day, count: byDay.get(day) ?? 0 }));

    const categories = await Promise.all(
      Object.keys(CUSTOMER_CATEGORIES).map(async (category) => ({
        category,
        count: await readCounter(
          ctx,
          customerCategoryKey(scope, category),
          staff.employee.workspaceId,
        ),
      })),
    );

    const employees = staff.employee.workspaceId
      ? await ctx.db
          .query("employees")
          .withIndex("by_workspaceId_and_status", (q) =>
            q
              .eq("workspaceId", staff.employee.workspaceId)
              .eq("status", "active"),
          )
          .take(1000)
      : await ctx.db
          .query("employees")
          .withIndex("by_status", (q) => q.eq("status", "active"))
          .take(1000);

    const recent = !staff.permissions.includes("customers.view")
      ? []
      : branchId
        ? await ctx.db
            .query("customers")
            .withIndex("by_branchId", (q) => q.eq("branchId", branchId))
            .order("desc")
            .take(6)
        : staff.employee.workspaceId
          ? await ctx.db
              .query("customers")
              .withIndex("by_workspaceId", (q) =>
                q.eq("workspaceId", staff.employee.workspaceId),
              )
              .order("desc")
              .take(6)
          : await ctx.db.query("customers").order("desc").take(6);

    return {
      wash: await washFigures(
        ctx,
        scope,
        days,
        before,
        staff.employee.workspaceId,
      ),
      totalCustomers: await readCounter(
        ctx,
        customerTotalKey(scope),
        staff.employee.workspaceId,
      ),
      newCustomers: trend.reduce((total, row) => total + row.count, 0),
      previousNewCustomers: sum(previous),
      activeStaff: employees.filter((e) => !branchId || e.branchId === branchId).length,
      trend,
      categories,
      recent: recent.map((c) => ({
        _id: c._id,
        number: c.number,
        fullName: c.fullName,
        phone: c.phone,
        category: c.category,
        registeredAt: c.registeredAt,
      })),
    };
  },
});
