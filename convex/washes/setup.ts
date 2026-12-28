import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { mutation, query, type MutationCtx } from "../_generated/server";
import { branchScope, requirePermission } from "../lib/access";
import { logAudit } from "../lib/audit";
import { washSettings } from "../lib/carWash";
import { fail, optionalText, requireText } from "../lib/errors";
import {
  commissionRateMode,
  commissionSchemeValidator,
  pricingType,
  serviceCommission,
  serviceKind,
  sizeValidator,
  stageValidator,
} from "../schema/carWash";
import { CORE_STAGES, DEFAULT_STAGES } from "../shared/carWash";

export const settings = query({
  args: {},
  handler: async (ctx) => {
    const staff = await requirePermission(ctx, "washes.view");
    return await washSettings(ctx, staff.employee.workspaceId);
  },
});

export const services = query({
  args: {},
  handler: async (ctx) => {
    const staff = await requirePermission(ctx, "washes.view");
    const rows = staff.employee.workspaceId
      ? await ctx.db
          .query("washServices")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", staff.employee.workspaceId),
          )
          .take(200)
      : await ctx.db.query("washServices").take(200);
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  },
});

function cleanCents(value: number | undefined, label: string) {
  if (value === undefined || !Number.isInteger(value) || value < 0 || value > 1_000_000_000) {
    fail("BAD_REQUEST", `${label} must be a valid amount`);
  }
  return value;
}

function cleanRate(value: number, type: "none" | "fixed" | "percent" | "per_vehicle") {
  if (type === "none") return 0;
  if (type === "percent") {
    if (!Number.isInteger(value) || value < 0 || value > 10_000) {
      fail("BAD_REQUEST", "Commission must be from 0 to 100 percent");
    }
    return value;
  }
  return cleanCents(value, "Commission");
}

export const saveService = mutation({
  args: {
    serviceId: v.optional(v.id("washServices")),
    name: v.string(),
    description: v.optional(v.string()),
    kind: serviceKind,
    pricing: pricingType,
    priceCents: v.optional(v.number()),
    sizePrices: v.optional(v.record(v.string(), v.number())),
    durationMinutes: v.number(),
    includes: v.array(v.id("washServices")),
    commissionType: serviceCommission,
    commissionValue: v.number(),
    active: v.boolean(),
  },
  handler: async (ctx, { serviceId, ...args }) => {
    const staff = await requirePermission(ctx, "washes.configure");
    const name = requireText(args.name, "Name", 80);
    if (!Number.isInteger(args.durationMinutes) || args.durationMinutes < 0 || args.durationMinutes > 1440) {
      fail("BAD_REQUEST", "Enter the duration in minutes");
    }
    const { sizes } = await washSettings(ctx, staff.employee.workspaceId);
    const sizePrices = Object.fromEntries(
      Object.entries(args.sizePrices ?? {})
        .filter(([key]) => sizes.some((s) => s.key === key))
        .map(([key, value]) => [key, cleanCents(value, "Price")]),
    );
    if (args.pricing === "by_size" && Object.keys(sizePrices).length === 0) {
      fail("BAD_REQUEST", "Enter a price for at least one vehicle size");
    }
    const all = staff.employee.workspaceId
      ? await ctx.db
          .query("washServices")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", staff.employee.workspaceId),
          )
          .take(200)
      : await ctx.db.query("washServices").take(200);
    if (!serviceId && all.length >= 200) fail("BAD_REQUEST", "The catalogue is limited to 200 entries");
    if (all.some((s) => s._id !== serviceId && s.name.toLowerCase() === name.toLowerCase())) {
      fail("CONFLICT", "A service with this name already exists");
    }
    for (const includedServiceId of args.includes) {
      const includedService = await ctx.db.get("washServices", includedServiceId);
      if (
        !includedService ||
        (staff.employee.workspaceId &&
          includedService.workspaceId !== staff.employee.workspaceId)
      ) {
        fail("BAD_REQUEST", "Package items must belong to this workspace");
      }
    }
    const fields = {
      name,
      description: optionalText(args.description, "Description", 300),
      kind: args.kind,
      pricing: args.pricing,
      priceCents: args.pricing === "fixed" ? cleanCents(args.priceCents, "Price") : undefined,
      sizePrices: args.pricing === "by_size" ? sizePrices : undefined,
      durationMinutes: args.durationMinutes,
      includes: args.kind === "package" ? args.includes.filter((id) => id !== serviceId) : [],
      commissionType: args.commissionType,
      commissionValue: cleanRate(args.commissionValue, args.commissionType),
      active: args.active,
    };
    let id: Id<"washServices">;
    if (serviceId) {
      const existing = await ctx.db.get("washServices", serviceId);
      if (
        !existing ||
        (staff.employee.workspaceId &&
          existing.workspaceId !== staff.employee.workspaceId)
      ) {
        fail("NOT_FOUND", "Service not found");
      }
      await ctx.db.patch("washServices", serviceId, fields);
      id = serviceId;
    } else {
      id = await ctx.db.insert("washServices", {
        ...fields,
        workspaceId: staff.employee.workspaceId,
      });
    }
    await logAudit(ctx, staff, {
      action: serviceId ? "washService.updated" : "washService.created",
      entityType: "washService",
      entityId: id,
      summary: `${serviceId ? "Updated" : "Added"} the ${name} ${args.kind}`,
    });
    return id;
  },
});

export const saveBay = mutation({
  args: {
    bayId: v.optional(v.id("washBays")),
    branchId: v.id("branches"),
    name: v.string(),
    maintenance: v.boolean(),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "washes.bays");
    branchScope(staff, args.branchId);
    if (!(await ctx.db.get("branches", args.branchId))) fail("NOT_FOUND", "Branch not found");
    const name = requireText(args.name, "Bay name", 40);
    const siblings = await ctx.db
      .query("washBays")
      .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
      .take(50);
    if (siblings.some((b) => b._id !== args.bayId && b.name.toLowerCase() === name.toLowerCase())) {
      fail("CONFLICT", "This branch already has a bay with that name");
    }
    if (args.bayId) {
      const bay = siblings.find((b) => b._id === args.bayId);
      if (!bay) fail("NOT_FOUND", "Bay not found");
      if (args.maintenance && bay.currentJobId) {
        fail("CONFLICT", "Move the vehicle out before starting maintenance");
      }
      await ctx.db.patch("washBays", bay._id, { name, maintenance: args.maintenance });
    } else {
      if (siblings.length >= 50) fail("BAD_REQUEST", "A branch can have up to 50 bays");
      await ctx.db.insert("washBays", {
        workspaceId: staff.employee.workspaceId,
        branchId: args.branchId,
        name,
        maintenance: args.maintenance,
      });
    }
    await logAudit(ctx, staff, {
      action: "washBay.saved",
      entityType: "washBay",
      entityId: args.bayId ?? args.branchId,
      summary: `Saved bay ${name}${args.maintenance ? " (maintenance)" : ""}`,
      branchId: args.branchId,
    });
    return null;
  },
});

/** A removed stage must not strand vehicles that are still in it. */
async function assertStagesUnused(
  ctx: MutationCtx,
  keys: string[],
  workspaceId?: Id<"workspaces">,
) {
  if (keys.length === 0) return;
  const open = workspaceId
    ? await ctx.db
        .query("washJobs")
          .withIndex("by_workspaceId_and_status", (q) =>
            q.eq("workspaceId", workspaceId).eq("status", "open"),
        )
        .take(500)
    : await ctx.db
        .query("washJobs")
        .withIndex("by_status_and_branchId", (q) =>
          q.eq("status", "open"),
        )
        .take(500);
  const busy = open.find((job) => keys.includes(job.stage));
  if (busy) fail("CONFLICT", `${busy.plate} is in a stage you are removing or turning off`);
}

export const saveSettings = mutation({
  args: {
    stages: v.array(stageValidator),
    sizes: v.array(sizeValidator),
    commission: commissionSchemeValidator,
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "washes.configure");
    const current = await washSettings(ctx, staff.employee.workspaceId);

    const stages = args.stages.map((stage) => ({
      key: stage.key,
      label: requireText(stage.label, "Stage name", 40),
      enabled: CORE_STAGES.includes(stage.key) || stage.enabled,
    }));
    const keys = stages.map((s) => s.key);
    // Built-in stages keep their order; custom ones sit between check-in and inspection.
    const builtIn = keys.filter((key) => DEFAULT_STAGES.some((s) => s.key === key));
    const inspection = keys.indexOf("inspection");
    const misplaced = keys.some(
      (key, i) => !DEFAULT_STAGES.some((s) => s.key === key) && (i === 0 || i > inspection),
    );
    if (
      new Set(keys).size !== keys.length ||
      keys.length > 20 ||
      builtIn.join() !== DEFAULT_STAGES.map((s) => s.key).join() ||
      misplaced
    ) {
      fail("BAD_REQUEST", "The stage list is not valid");
    }
    await assertStagesUnused(
      ctx,
      current.stages
        .filter((old) => !stages.some((s) => s.key === old.key && s.enabled))
        .map((s) => s.key),
      staff.employee.workspaceId,
    );

    const sizes = args.sizes.map((size) => ({
      key: size.key,
      label: requireText(size.label, "Size name", 40),
    }));
    if (sizes.length === 0 || sizes.length > 20 || new Set(sizes.map((s) => s.key)).size !== sizes.length) {
      fail("BAD_REQUEST", "Keep between 1 and 20 vehicle sizes");
    }

    const commission = {
      mode: args.commission.mode,
      percentBps: cleanRate(args.commission.percentBps, "percent"),
      perVehicleCents: cleanCents(args.commission.perVehicleCents, "Commission"),
    };
    const row = staff.employee.workspaceId
      ? await ctx.db
          .query("washSettings")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", staff.employee.workspaceId),
          )
          .first()
      : await ctx.db.query("washSettings").first();
    const settings = {
      workspaceId: staff.employee.workspaceId,
      stages,
      sizes,
      commission,
    };
    if (row) await ctx.db.replace("washSettings", row._id, settings);
    else await ctx.db.insert("washSettings", settings);
    await logAudit(ctx, staff, {
      action: "washSettings.updated",
      entityType: "washSettings",
      entityId: "washSettings",
      summary: "Updated car wash stages, sizes or commission",
    });
    return null;
  },
});

export const commissionRates = query({
  args: {},
  handler: async (ctx) => {
    const staff = await requirePermission(ctx, "washes.configure");
    return staff.employee.workspaceId
      ? await ctx.db
          .query("washCommissionRates")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", staff.employee.workspaceId),
          )
          .take(500)
      : await ctx.db.query("washCommissionRates").take(500);
  },
});

/** `default` removes the attendant's custom rate. */
export const setCommissionRate = mutation({
  args: {
    employeeId: v.id("employees"),
    mode: v.union(v.literal("default"), commissionRateMode),
    value: v.number(),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "washes.configure");
    const employee = await ctx.db.get("employees", args.employeeId);
    if (!employee) fail("NOT_FOUND", "Employee not found");
    if (
      staff.employee.workspaceId &&
      employee.workspaceId !== staff.employee.workspaceId
    ) {
      fail("NOT_FOUND", "Employee not found");
    }
    if (employee.branchId) branchScope(staff, employee.branchId);
    const existing = await ctx.db
      .query("washCommissionRates")
      .withIndex("by_employeeId", (q) => q.eq("employeeId", args.employeeId))
      .unique();
    if (args.mode === "default") {
      if (existing) await ctx.db.delete("washCommissionRates", existing._id);
    } else {
      const fields = { mode: args.mode, value: cleanRate(args.value, args.mode) };
      if (existing) await ctx.db.patch("washCommissionRates", existing._id, fields);
      else
        await ctx.db.insert("washCommissionRates", {
          workspaceId: staff.employee.workspaceId,
          employeeId: args.employeeId,
          ...fields,
        });
    }
    await logAudit(ctx, staff, {
      action: "employee.commission_changed",
      entityType: "employee",
      entityId: args.employeeId,
      summary: `Changed the commission rate of ${employee.fullName}`,
      branchId: employee.branchId,
    });
    return null;
  },
});

export const bays = query({
  args: { branchId: v.optional(v.id("branches")) },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "washes.view");
    const branchId = branchScope(staff, args.branchId);
    const rows = branchId
      ? await ctx.db
          .query("washBays")
          .withIndex("by_branchId", (q) => q.eq("branchId", branchId))
          .take(50)
      : staff.employee.workspaceId
        ? await ctx.db
            .query("washBays")
            .withIndex("by_workspaceId", (q) =>
              q.eq("workspaceId", staff.employee.workspaceId),
            )
            .take(200)
        : await ctx.db.query("washBays").take(200);
    return rows.map((bay) => ({
      _id: bay._id,
      branchId: bay.branchId,
      name: bay.name,
      maintenance: bay.maintenance,
      occupied: bay.currentJobId !== undefined,
      jobId: bay.currentJobId,
    }));
  },
});
