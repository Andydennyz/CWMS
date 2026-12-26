import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { query, type QueryCtx } from "../_generated/server";
import { branchScope, requirePermission } from "../lib/access";
import { canPerform, washSettings } from "../lib/carWash";
import { fail } from "../lib/errors";
import { normalizePlate } from "../shared/carWash";
import { isDay, rangeLength } from "../shared/time";

async function openJobs(ctx: QueryCtx, branchId: Id<"branches"> | undefined) {
  return await ctx.db
    .query("washJobs")
    .withIndex("by_status_and_branchId", (q) =>
      branchId ? q.eq("status", "open").eq("branchId", branchId) : q.eq("status", "open"),
    )
    .take(200);
}

async function branchBays(ctx: QueryCtx, branchId: Id<"branches"> | undefined) {
  return branchId
    ? await ctx.db
        .query("washBays")
        .withIndex("by_branchId", (q) => q.eq("branchId", branchId))
        .take(50)
    : await ctx.db.query("washBays").take(200);
}

export const queue = query({
  args: { branchId: v.optional(v.id("branches")) },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "washes.view");
    const branchId = branchScope(staff, args.branchId);
    const jobs = await openJobs(ctx, branchId);
    const bays = await branchBays(ctx, branchId);
    const plates = new Map(jobs.map((job) => [job._id, job.plate]));
    return {
      jobs: jobs.sort((a, b) => a.arrivedAt.localeCompare(b.arrivedAt)),
      bays: bays.map((bay) => ({
        _id: bay._id,
        name: bay.name,
        maintenance: bay.maintenance,
        jobId: bay.currentJobId,
        plate: bay.currentJobId ? plates.get(bay.currentJobId) : undefined,
      })),
      stages: (await washSettings(ctx)).stages,
    };
  },
});

async function jobPayments(ctx: QueryCtx, jobId: Id<"washJobs">) {
  return await ctx.db
    .query("payments")
    .withIndex("by_washJobId", (q) => q.eq("washJobId", jobId))
    .take(100);
}

export const get = query({
  args: { jobId: v.string() },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "washes.view");
    const id = ctx.db.normalizeId("washJobs", args.jobId);
    const job = id ? await ctx.db.get("washJobs", id) : null;
    if (!job) return null;
    branchScope(staff, job.branchId);
    const branch = await ctx.db.get("branches", job.branchId);
    const business = await ctx.db.query("businessSettings").first();
    const history = await ctx.db
      .query("auditLogs")
      .withIndex("by_entityType_and_entityId", (q) =>
        q.eq("entityType", "washJob").eq("entityId", job._id),
      )
      .order("desc")
      .take(100);
    const { stages, sizes } = await washSettings(ctx);
    return {
      job,
      payments: await jobPayments(ctx, job._id),
      history,
      stages,
      sizes,
      branch: { name: branch?.name ?? "", address: branch?.address, phone: branch?.phone },
      business: {
        name: business?.name ?? "",
        currency: business?.currency ?? "KES",
        phone: business?.phone,
        address: business?.address,
      },
    };
  },
});

export const history = query({
  args: {
    paginationOpts: paginationOptsValidator,
    branchId: v.optional(v.id("branches")),
    owingOnly: v.boolean(),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "washes.view");
    const branchId = branchScope(staff, args.branchId);
    const table = ctx.db.query("washJobs");
    const rows = args.owingOnly
      ? table.withIndex("by_owing_and_branchId", (q) =>
          branchId ? q.eq("owing", true).eq("branchId", branchId) : q.eq("owing", true),
        )
      : branchId
        ? table.withIndex("by_branchId", (q) => q.eq("branchId", branchId))
        : table;
    return await rows.order("desc").paginate(args.paginationOpts);
  },
});

/** A customer's vehicles, recent washes and what they still owe. */
export const forCustomer = query({
  args: { customerId: v.string() },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "washes.view");
    const customerId = ctx.db.normalizeId("customers", args.customerId);
    if (!customerId) return null;
    const vehicles = await ctx.db
      .query("vehicles")
      .withIndex("by_customerId", (q) => q.eq("customerId", customerId))
      .take(50);
    const jobs = await ctx.db
      .query("washJobs")
      .withIndex("by_customerId", (q) => q.eq("customerId", customerId))
      .order("desc")
      .take(100);
    // Read separately so an old unpaid wash is never missed behind newer ones.
    const owing = await ctx.db
      .query("washJobs")
      .withIndex("by_customerId_and_owing", (q) => q.eq("customerId", customerId).eq("owing", true))
      .take(500);
    // Staff limited to a branch only see the jobs done there.
    const own = staff.permissions.includes("branches.all") ? undefined : staff.employee.branchId;
    const visible = (rows: Doc<"washJobs">[]) =>
      own ? rows.filter((job) => job.branchId === own) : rows;
    return {
      vehicles,
      jobs: visible(jobs).slice(0, 20),
      owingCents: visible(owing).reduce((sum, job) => sum + job.totalCents - job.paidCents, 0),
      sizes: (await washSettings(ctx)).sizes,
    };
  },
});

/** Global search by registration number or job number. */
export const lookup = query({
  args: { term: v.string() },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "washes.view");
    const term = args.term.trim();
    const jobMatch = /^wsh-?(\d+)$/i.exec(term);
    if (jobMatch) {
      const number = `WSH-${jobMatch[1].padStart(5, "0")}`;
      const job = await ctx.db
        .query("washJobs")
        .withIndex("by_number", (q) => q.eq("number", number))
        .first();
      const allowed =
        job &&
        (staff.permissions.includes("branches.all") || job.branchId === staff.employee.branchId);
      return { vehicles: [], job: allowed ? { _id: job._id, number: job.number, plate: job.plate } : null };
    }
    const plate = normalizePlate(term);
    if (plate.length < 3 || !/\d/.test(plate)) return { vehicles: [], job: null };
    const vehicles = await ctx.db
      .query("vehicles")
      .withIndex("by_plateNormalized", (q) =>
        q.gte("plateNormalized", plate).lt("plateNormalized", `${plate}\uffff`),
      )
      .take(8);
    return {
      vehicles: vehicles.map((vehicle) => ({
        _id: vehicle._id,
        plate: vehicle.plate,
        make: vehicle.make,
        customerId: vehicle.customerId,
      })),
      job: null,
    };
  },
});

export const attendants = query({
  args: { branchId: v.id("branches") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "washes.view");
    branchScope(staff, args.branchId);
    const employees = await ctx.db
      .query("employees")
      .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
      .take(200);
    const active = employees.filter((e) => e.status === "active");
    const flags = await Promise.all(active.map((e) => canPerform(ctx, e)));
    return active.filter((_, i) => flags[i]).map((e) => ({ _id: e._id, fullName: e.fullName }));
  },
});

type Totals = {
  employeeId: Id<"employees">;
  name: string;
  jobs: number;
  commissionCents: number;
  ratingSum: number;
  ratingCount: number;
  minutes: number;
  timedJobs: number;
};

function summarise(rows: Doc<"washWork">[]) {
  const totals = new Map<Id<"employees">, Totals>();
  for (const row of rows) {
    const entry = totals.get(row.employeeId) ?? {
      employeeId: row.employeeId,
      name: row.employeeName,
      jobs: 0,
      commissionCents: 0,
      ratingSum: 0,
      ratingCount: 0,
      minutes: 0,
      timedJobs: 0,
    };
    entry.jobs += 1;
    entry.commissionCents += row.commissionCents;
    if (row.rating !== undefined) {
      entry.ratingSum += row.rating;
      entry.ratingCount += 1;
    }
    if (row.minutes !== undefined) {
      entry.minutes += row.minutes;
      entry.timedJobs += 1;
    }
    totals.set(row.employeeId, entry);
  }
  return [...totals.values()].sort((a, b) => b.jobs - a.jobs);
}

/** Without `commissions.view`, staff see only their own work. */
export const performance = query({
  args: { branchId: v.optional(v.id("branches")), from: v.string(), to: v.string() },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "washes.view");
    if (!isDay(args.from) || !isDay(args.to) || args.from > args.to) {
      fail("BAD_REQUEST", "Choose a valid date range");
    }
    if (rangeLength(args.from, args.to) > 366) fail("BAD_REQUEST", "Choose a shorter range");
    const everyone = staff.permissions.includes("commissions.view");
    const branchId = everyone ? branchScope(staff, args.branchId) : undefined;
    const table = ctx.db.query("washWork");
    const source = !everyone
      ? table.withIndex("by_employeeId_and_day", (q) =>
          q.eq("employeeId", staff.employee._id).gte("day", args.from).lte("day", args.to),
        )
      : branchId
        ? table.withIndex("by_branchId_and_day", (q) =>
            q.eq("branchId", branchId).gte("day", args.from).lte("day", args.to),
          )
        : table.withIndex("by_day", (q) => q.gte("day", args.from).lte("day", args.to));
    const rows = await source.order("desc").take(3000);
    return { rows: summarise(rows), truncated: rows.length === 3000, everyone };
  },
});
