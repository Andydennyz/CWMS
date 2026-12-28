import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { mutation, query } from "../_generated/server";
import { assertBranch } from "../lib/customers";
import { branchScope, requirePermission } from "../lib/access";
import { logAudit } from "../lib/audit";
import { fail, requireText } from "../lib/errors";
import { carpetExtraKind } from "../schema/carpet";

const MAX_CENTS = 1_000_000_000;

function cleanCents(value: number, label: string, allowZero = true) {
  if (
    !Number.isSafeInteger(value) ||
    value < (allowZero ? 0 : 1) ||
    value > MAX_CENTS
  ) {
    fail("BAD_REQUEST", `${label} must be a valid amount`);
  }
  return value;
}

function keyFromLabel(label: string, field: string) {
  const key = label
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  if (!key) fail("BAD_REQUEST", `${field} must include letters or numbers`);
  return key;
}

export const configuration = query({
  args: { branchId: v.id("branches") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.view");
    branchScope(staff, args.branchId);
    const branch = await ctx.db.get("branches", args.branchId);
    if (!branch?.active) fail("NOT_FOUND", "Branch not found");
    const [rules, extras, settings, business] = await Promise.all([
      ctx.db
        .query("carpetPricingRules")
        .withIndex("by_branchId_and_categoryKey_and_methodKey", (q) =>
          q.eq("branchId", args.branchId),
        )
        .take(200),
      ctx.db
        .query("carpetExtras")
        .withIndex("by_branchId_and_kind_and_key", (q) =>
          q.eq("branchId", args.branchId),
        )
        .take(200),
      ctx.db
        .query("carpetSettings")
        .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
        .unique(),
      staff.employee.workspaceId
        ? ctx.db
            .query("businessSettings")
            .withIndex("by_workspaceId", (q) =>
              q.eq("workspaceId", staff.employee.workspaceId),
            )
            .first()
        : ctx.db.query("businessSettings").first(),
    ]);
    return {
      rules: rules.sort(
        (a, b) =>
          a.category.localeCompare(b.category) ||
          a.method.localeCompare(b.method),
      ),
      extras: extras.sort((a, b) => a.name.localeCompare(b.name)),
      settings: {
        transportFeeCents: settings?.transportFeeCents ?? 0,
        minimumOrderCents: settings?.minimumOrderCents ?? 0,
      },
      currency: business?.currency ?? "KES",
    };
  },
});

export const savePricingRule = mutation({
  args: {
    ruleId: v.optional(v.id("carpetPricingRules")),
    branchId: v.id("branches"),
    category: v.string(),
    method: v.string(),
    rateCentsPerSquareMeter: v.number(),
    minimumChargeCents: v.number(),
    active: v.boolean(),
  },
  handler: async (ctx, args): Promise<Id<"carpetPricingRules">> => {
    const staff = await requirePermission(ctx, "carpets.configure");
    await assertBranch(ctx, staff, args.branchId);
    const category = requireText(args.category, "Carpet category", 60);
    const method = requireText(args.method, "Cleaning method", 60);
    const categoryKey = keyFromLabel(category, "Carpet category");
    const methodKey = keyFromLabel(method, "Cleaning method");
    const rateCentsPerSquareMeter = cleanCents(
      args.rateCentsPerSquareMeter,
      "Price per square metre",
      false,
    );
    const minimumChargeCents = cleanCents(
      args.minimumChargeCents,
      "Minimum carpet charge",
    );
    const existing = await ctx.db
      .query("carpetPricingRules")
      .withIndex("by_branchId_and_categoryKey_and_methodKey", (q) =>
        q
          .eq("branchId", args.branchId)
          .eq("categoryKey", categoryKey)
          .eq("methodKey", methodKey),
      )
      .unique();
    if (existing && existing._id !== args.ruleId) {
      fail(
        "CONFLICT",
        "A pricing rule already exists for this category and method",
      );
    }

    const fields = {
      branchId: args.branchId,
      categoryKey,
      category,
      methodKey,
      method,
      rateCentsPerSquareMeter,
      minimumChargeCents,
      active: args.active,
    };
    let ruleId = args.ruleId;
    if (ruleId) {
      const current = await ctx.db.get("carpetPricingRules", ruleId);
      if (!current || current.branchId !== args.branchId)
        fail("NOT_FOUND", "Pricing rule not found");
      await ctx.db.patch("carpetPricingRules", ruleId, fields);
    } else {
      const rules = await ctx.db
        .query("carpetPricingRules")
        .withIndex("by_branchId_and_categoryKey_and_methodKey", (q) =>
          q.eq("branchId", args.branchId),
        )
        .take(200);
      if (rules.length >= 200)
        fail("BAD_REQUEST", "This branch has reached its pricing rule limit");
      ruleId = await ctx.db.insert("carpetPricingRules", fields);
    }
    await logAudit(ctx, staff, {
      action: args.ruleId
        ? "carpetPricing.rule_updated"
        : "carpetPricing.rule_created",
      entityType: "carpetPricing",
      entityId: ruleId,
      summary: `${args.ruleId ? "Updated" : "Added"} ${category} · ${method} carpet pricing`,
      branchId: args.branchId,
    });
    return ruleId;
  },
});

export const saveExtra = mutation({
  args: {
    extraId: v.optional(v.id("carpetExtras")),
    branchId: v.id("branches"),
    name: v.string(),
    kind: carpetExtraKind,
    priceCents: v.number(),
    active: v.boolean(),
  },
  handler: async (ctx, args): Promise<Id<"carpetExtras">> => {
    const staff = await requirePermission(ctx, "carpets.configure");
    await assertBranch(ctx, staff, args.branchId);
    const name = requireText(args.name, "Charge name", 80);
    const key = keyFromLabel(name, "Charge name");
    const priceCents = cleanCents(args.priceCents, "Charge");
    const existing = await ctx.db
      .query("carpetExtras")
      .withIndex("by_branchId_and_kind_and_key", (q) =>
        q.eq("branchId", args.branchId).eq("kind", args.kind).eq("key", key),
      )
      .unique();
    if (existing && existing._id !== args.extraId) {
      fail("CONFLICT", "A charge with this name already exists");
    }
    const fields = {
      branchId: args.branchId,
      key,
      name,
      kind: args.kind,
      priceCents,
      active: args.active,
    };
    let extraId = args.extraId;
    if (extraId) {
      const current = await ctx.db.get("carpetExtras", extraId);
      if (!current || current.branchId !== args.branchId)
        fail("NOT_FOUND", "Charge not found");
      await ctx.db.patch("carpetExtras", extraId, fields);
    } else {
      const extras = await ctx.db
        .query("carpetExtras")
        .withIndex("by_branchId_and_kind_and_key", (q) =>
          q.eq("branchId", args.branchId),
        )
        .take(200);
      if (extras.length >= 200)
        fail("BAD_REQUEST", "This branch has reached its charge limit");
      extraId = await ctx.db.insert("carpetExtras", fields);
    }
    await logAudit(ctx, staff, {
      action: args.extraId
        ? "carpetPricing.charge_updated"
        : "carpetPricing.charge_created",
      entityType: "carpetPricing",
      entityId: extraId,
      summary: `${args.extraId ? "Updated" : "Added"} ${name}`,
      branchId: args.branchId,
    });
    return extraId;
  },
});

export const saveSettings = mutation({
  args: {
    branchId: v.id("branches"),
    transportFeeCents: v.number(),
    minimumOrderCents: v.number(),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.configure");
    await assertBranch(ctx, staff, args.branchId);
    const fields = {
      branchId: args.branchId,
      transportFeeCents: cleanCents(args.transportFeeCents, "Transport fee"),
      minimumOrderCents: cleanCents(
        args.minimumOrderCents,
        "Minimum order charge",
      ),
    };
    const current = await ctx.db
      .query("carpetSettings")
      .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
      .unique();
    if (current) await ctx.db.patch("carpetSettings", current._id, fields);
    else await ctx.db.insert("carpetSettings", fields);
    await logAudit(ctx, staff, {
      action: "carpetPricing.settings_updated",
      entityType: "carpetPricing",
      entityId: args.branchId,
      summary: "Updated carpet transport and minimum order charges",
      branchId: args.branchId,
    });
    return null;
  },
});
