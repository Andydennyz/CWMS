import { v } from "convex/values";
import { query } from "./_generated/server";
import { branchScope, requirePermission } from "./lib/access";
import { fail } from "./lib/errors";
import {
  addDays,
  businessTimeRangeBounds,
  isDay,
  rangeLength,
} from "./shared/time";

const REPORT_LIMIT = 3000;

function validateRange(from: string, to: string) {
  if (!isDay(from) || !isDay(to) || from > to) {
    fail("BAD_REQUEST", "Choose a valid date range");
  }
  if (rangeLength(from, to) > 366) {
    fail("BAD_REQUEST", "Choose a range of one year or less");
  }
  return businessTimeRangeBounds(from, to);
}

export const workspace = query({
  args: {
    branchId: v.id("branches"),
    from: v.string(),
    to: v.string(),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "reports.view");
    branchScope(staff, args.branchId);
    const bounds = validateRange(args.from, args.to);
    const branch = await ctx.db.get("branches", args.branchId);
    if (!branch) fail("NOT_FOUND", "Branch not found");

    const scope = String(args.branchId);
    const [
      arrivals,
      completions,
      washJobs,
      work,
      carpetOrders,
      stageHistory,
      registeredCustomers,
      inventoryMovements,
    ] = await Promise.all([
      ctx.db
        .query("dailyStats")
        .withIndex("by_metric_and_scope_and_day", (q) =>
          q
            .eq("metric", "washJobs")
            .eq("scope", scope)
            .gte("day", args.from)
            .lte("day", args.to),
        )
        .take(366),
      ctx.db
        .query("dailyStats")
        .withIndex("by_metric_and_scope_and_day", (q) =>
          q
            .eq("metric", "washCompleted")
            .eq("scope", scope)
            .gte("day", args.from)
            .lte("day", args.to),
        )
        .take(366),
      ctx.db
        .query("washJobs")
        .withIndex("by_branchId_and_arrivedAt", (q) =>
          q
            .eq("branchId", args.branchId)
            .gte("arrivedAt", bounds.from)
            .lte("arrivedAt", bounds.to),
        )
        .take(REPORT_LIMIT + 1),
      ctx.db
        .query("washWork")
        .withIndex("by_branchId_and_day", (q) =>
          q
            .eq("branchId", args.branchId)
            .gte("day", args.from)
            .lte("day", args.to),
        )
        .take(REPORT_LIMIT + 1),
      ctx.db
        .query("carpetOrders")
        .withIndex("by_branchId_and_createdAt", (q) =>
          q
            .eq("branchId", args.branchId)
            .gte("createdAt", bounds.from)
            .lte("createdAt", bounds.to),
        )
        .take(REPORT_LIMIT + 1),
      ctx.db
        .query("carpetStageHistory")
        .withIndex("by_branchId_and_changedAt", (q) =>
          q
            .eq("branchId", args.branchId)
            .gte("changedAt", bounds.from)
            .lte("changedAt", bounds.to),
        )
        .take(REPORT_LIMIT + 1),
      ctx.db
        .query("customers")
        .withIndex("by_branchId_and_registeredAt", (q) =>
          q
            .eq("branchId", args.branchId)
            .gte("registeredAt", bounds.from)
            .lte("registeredAt", bounds.to),
        )
        .take(REPORT_LIMIT + 1),
      ctx.db
        .query("inventoryMovements")
        .withIndex("by_branchId_and_at", (q) =>
          q
            .eq("branchId", args.branchId)
            .gte("at", bounds.from)
            .lte("at", bounds.to),
        )
        .take(REPORT_LIMIT + 1),
    ]);

    const daily = new Map<
      string,
      { day: string; arrived: number; completed: number }
    >();
    for (let day = args.from; day <= args.to; day = addDays(day, 1)) {
      daily.set(day, { day, arrived: 0, completed: 0 });
    }
    for (const row of arrivals) {
      const current = daily.get(row.day);
      if (current) current.arrived = row.value;
    }
    for (const row of completions) {
      const current = daily.get(row.day);
      if (current) current.completed = row.value;
    }

    const now = Date.now();
    const startedJobs = washJobs.filter((job) => job.startedAt);
    const averageWaitMinutes = startedJobs.length
      ? Math.round(
          startedJobs.reduce(
            (total, job) =>
              total +
              (Date.parse(job.startedAt!) - Date.parse(job.arrivedAt)) / 60_000,
            0,
          ) / startedJobs.length,
        )
      : 0;
    const delayedJobs = washJobs.filter(
      (job) =>
        job.status !== "cancelled" &&
        job.status !== "collected" &&
        !job.startedAt &&
        now - Date.parse(job.arrivedAt) > 15 * 60_000,
    );

    const activityByCustomer = new Map<
      string,
      { customerId: string; customerName: string; visits: number }
    >();
    const addActivity = (customerId: string, customerName: string) => {
      const current = activityByCustomer.get(customerId);
      if (current) current.visits += 1;
      else
        activityByCustomer.set(customerId, {
          customerId,
          customerName,
          visits: 1,
        });
    };
    for (const job of washJobs) {
      if (job.status !== "cancelled")
        addActivity(job.customerId, job.customerName);
    }
    for (const order of carpetOrders)
      addActivity(order.customerId, order.customerName);

    const staffByEmployee = new Map<
      string,
      {
        employeeId: string;
        employeeName: string;
        washJobs: number;
        carpetStageChanges: number;
        totalMinutes: number;
        timedJobs: number;
        ratingTotal: number;
        ratedJobs: number;
      }
    >();
    const employee = (id: string, name: string) => {
      const current = staffByEmployee.get(id);
      if (current) return current;
      const created = {
        employeeId: id,
        employeeName: name,
        washJobs: 0,
        carpetStageChanges: 0,
        totalMinutes: 0,
        timedJobs: 0,
        ratingTotal: 0,
        ratedJobs: 0,
      };
      staffByEmployee.set(id, created);
      return created;
    };
    for (const row of work) {
      const current = employee(row.employeeId, row.employeeName);
      current.washJobs += 1;
      if (row.minutes !== undefined) {
        current.totalMinutes += row.minutes;
        current.timedJobs += 1;
      }
      if (row.rating !== undefined) {
        current.ratingTotal += row.rating;
        current.ratedJobs += 1;
      }
    }
    for (const row of stageHistory) {
      employee(row.changedByEmployeeId, row.changedByName).carpetStageChanges +=
        1;
    }

    const movementSummary = new Map<
      string,
      {
        productName: string;
        type: string;
        movements: number;
        quantityChange: number;
      }
    >();
    for (const movement of inventoryMovements) {
      const key = `${movement.productName}:${movement.type}`;
      const current = movementSummary.get(key) ?? {
        productName: movement.productName,
        type: movement.type,
        movements: 0,
        quantityChange: 0,
      };
      current.movements += 1;
      current.quantityChange += movement.quantityChange;
      movementSummary.set(key, current);
    }

    const customerRows = [...activityByCustomer.values()].sort(
      (a, b) =>
        b.visits - a.visits || a.customerName.localeCompare(b.customerName),
    );
    const repeatCustomers = customerRows.filter(
      (customer) => customer.visits > 1,
    ).length;
    const truncation = {
      washJobs: washJobs.length > REPORT_LIMIT,
      work: work.length > REPORT_LIMIT,
      carpetOrders: carpetOrders.length > REPORT_LIMIT,
      stageHistory: stageHistory.length > REPORT_LIMIT,
      registeredCustomers: registeredCustomers.length > REPORT_LIMIT,
      inventoryMovements: inventoryMovements.length > REPORT_LIMIT,
    };

    return {
      branch,
      range: { from: args.from, to: args.to },
      throughput: {
        daily: [...daily.values()],
        arrived: arrivals.reduce((total, row) => total + row.value, 0),
        completed: completions.reduce((total, row) => total + row.value, 0),
        averageWaitMinutes,
        delayed: delayedJobs.length,
        delayedJobs: delayedJobs.slice(0, 100).map((job) => ({
          number: job.number,
          customerName: job.customerName,
          arrivedAt: job.arrivedAt,
          startedAt: job.startedAt,
          stage: job.stage,
        })),
      },
      retention: {
        activeCustomers: customerRows.length,
        repeatCustomers,
        repeatRatePercent: customerRows.length
          ? Math.round((repeatCustomers / customerRows.length) * 1000) / 10
          : 0,
        newCustomers: registeredCustomers.length,
        topCustomers: customerRows.slice(0, 100),
      },
      staff: [...staffByEmployee.values()]
        .map((row) => ({
          ...row,
          averageMinutes: row.timedJobs
            ? Math.round(row.totalMinutes / row.timedJobs)
            : 0,
          averageRating: row.ratedJobs
            ? Math.round((row.ratingTotal / row.ratedJobs) * 10) / 10
            : null,
        }))
        .sort(
          (a, b) =>
            b.washJobs +
            b.carpetStageChanges -
            (a.washJobs + a.carpetStageChanges),
        ),
      stock: [...movementSummary.values()].sort(
        (a, b) =>
          b.movements - a.movements ||
          a.productName.localeCompare(b.productName),
      ),
      truncation,
    };
  },
});
