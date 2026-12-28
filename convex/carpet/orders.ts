import { v, type Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, type MutationCtx } from "../_generated/server";
import { branchScope, requirePermission, type Staff } from "../lib/access";
import { logAudit } from "../lib/audit";
import { registerCustomer } from "../lib/customers";
import { nextNumber } from "../lib/counters";
import { fail, optionalText, requireText } from "../lib/errors";
import { areaInSquareMeters, cleaningPriceCents } from "../shared/carpet";
import { DEFAULT_CARPET_STAGES } from "../shared/carpetWorkflow";
import { isDay } from "../shared/time";

const customerChoice = v.union(
  v.object({ kind: v.literal("existing"), customerId: v.id("customers") }),
  v.object({ kind: v.literal("new"), fullName: v.string(), phone: v.string() }),
);

const carpetInput = v.object({
  description: v.string(),
  color: v.optional(v.string()),
  condition: v.optional(v.string()),
  length: v.number(),
  width: v.number(),
  unit: v.union(v.literal("m"), v.literal("ft")),
  pricingRuleId: v.id("carpetPricingRules"),
  extraIds: v.array(v.id("carpetExtras")),
});

const MAX_CENTS = 1_000_000_000;
const MAX_DIMENSION = 100;

async function resolveCustomer(
  ctx: MutationCtx,
  staff: Staff,
  choice: Infer<typeof customerChoice>,
  branchId: Id<"branches">,
): Promise<Doc<"customers">> {
  let customerId: Id<"customers">;
  if (choice.kind === "existing") {
    customerId = choice.customerId;
  } else {
    if (!staff.permissions.includes("customers.manage")) {
      fail("FORBIDDEN", "Your role cannot register new customers");
    }
    customerId = await registerCustomer(ctx, staff, {
      fullName: choice.fullName,
      phone: choice.phone,
      category: "walk_in",
      preferredChannel: "sms",
      status: "active",
      branchId,
    });
  }
  const customer = await ctx.db.get("customers", customerId);
  if (!customer) fail("NOT_FOUND", "Customer not found");
  if (
    staff.employee.workspaceId &&
    customer.workspaceId !== staff.employee.workspaceId
  ) {
    fail("NOT_FOUND", "Customer not found");
  }
  if (customer.status === "blocked")
    fail("FORBIDDEN", `${customer.fullName} is blocked`);
  return customer;
}

function cleanCents(value: number, label: string) {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_CENTS) {
    fail("BAD_REQUEST", `${label} must be a valid amount`);
  }
  return value;
}

export const create = mutation({
  args: {
    branchId: v.id("branches"),
    customer: customerChoice,
    pickupLocation: v.string(),
    deliveryLocation: v.string(),
    pickupDate: v.string(),
    expectedCompletionDate: v.string(),
    instructions: v.optional(v.string()),
    chargeTransport: v.boolean(),
    discountCents: v.number(),
    discountReason: v.optional(v.string()),
    carpets: v.array(carpetInput),
  },
  handler: async (ctx, args): Promise<Id<"carpetOrders">> => {
    const staff = await requirePermission(ctx, "carpets.manage");
    await branchScope(staff, args.branchId);
    const branch = await ctx.db.get("branches", args.branchId);
    if (!branch?.active) fail("BAD_REQUEST", "Choose an active branch");
    if (args.carpets.length === 0 || args.carpets.length > 30) {
      fail("BAD_REQUEST", "An order must contain between 1 and 30 carpets");
    }
    if (!isDay(args.pickupDate) || !isDay(args.expectedCompletionDate)) {
      fail("BAD_REQUEST", "Enter valid pickup and completion dates");
    }
    if (args.expectedCompletionDate < args.pickupDate) {
      fail("BAD_REQUEST", "Expected completion cannot be before pickup");
    }

    const customer = await resolveCustomer(
      ctx,
      staff,
      args.customer,
      args.branchId,
    );
    const settings = await ctx.db
      .query("carpetSettings")
      .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
      .unique();
    const workflowSettings = await ctx.db
      .query("carpetWorkflowSettings")
      .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
      .unique();
    const firstStage = workflowSettings?.stages[0] ?? DEFAULT_CARPET_STAGES[0];
    const prepared = await Promise.all(
      args.carpets.map(async (input) => {
        const description = requireText(
          input.description,
          "Carpet description",
          160,
        );
        if (
          !Number.isFinite(input.length) ||
          !Number.isFinite(input.width) ||
          input.length <= 0 ||
          input.width <= 0 ||
          input.length > MAX_DIMENSION ||
          input.width > MAX_DIMENSION
        ) {
          fail(
            "BAD_REQUEST",
            "Carpet dimensions must be greater than zero and no more than 100",
          );
        }
        const rule = await ctx.db.get(
          "carpetPricingRules",
          input.pricingRuleId,
        );
        if (!rule || rule.branchId !== args.branchId || !rule.active) {
          fail("BAD_REQUEST", "Choose an active pricing rule for this branch");
        }
        const extraIds = [...new Set(input.extraIds)];
        if (extraIds.length > 12)
          fail("BAD_REQUEST", "Choose up to 12 additional charges per carpet");
        const extras = await Promise.all(
          extraIds.map(async (extraId) => {
            const extra = await ctx.db.get("carpetExtras", extraId);
            if (!extra || extra.branchId !== args.branchId || !extra.active) {
              fail(
                "BAD_REQUEST",
                "One of the selected charges is no longer available",
              );
            }
            return {
              name: extra.name,
              kind: extra.kind,
              priceCents: extra.priceCents,
            };
          }),
        );
        const areaSquareMeters = areaInSquareMeters(
          input.length,
          input.width,
          input.unit,
        );
        const cleaningCents = cleaningPriceCents(
          areaSquareMeters,
          rule.rateCentsPerSquareMeter,
          rule.minimumChargeCents,
        );
        if (!Number.isSafeInteger(cleaningCents) || cleaningCents > MAX_CENTS) {
          fail(
            "BAD_REQUEST",
            "Calculated carpet price is outside the supported range",
          );
        }
        const extraCents = extras.reduce(
          (sum, extra) => sum + extra.priceCents,
          0,
        );
        const totalCents = cleaningCents + extraCents;
        if (!Number.isSafeInteger(totalCents) || totalCents > MAX_CENTS) {
          fail("BAD_REQUEST", "Carpet total is outside the supported range");
        }
        return {
          input,
          description,
          rule,
          extras,
          areaSquareMeters,
          cleaningCents,
          totalCents,
        };
      }),
    );

    const itemsSubtotalCents = prepared.reduce(
      (sum, item) => sum + item.totalCents,
      0,
    );
    if (
      !Number.isSafeInteger(itemsSubtotalCents) ||
      itemsSubtotalCents > MAX_CENTS
    ) {
      fail("BAD_REQUEST", "Order subtotal is outside the supported range");
    }
    const minimumOrderCents = settings?.minimumOrderCents ?? 0;
    const minimumOrderAdjustmentCents = Math.max(
      minimumOrderCents - itemsSubtotalCents,
      0,
    );
    const transportFeeCents = args.chargeTransport
      ? (settings?.transportFeeCents ?? 0)
      : 0;
    const beforeDiscountCents =
      itemsSubtotalCents + minimumOrderAdjustmentCents + transportFeeCents;
    if (
      !Number.isSafeInteger(beforeDiscountCents) ||
      beforeDiscountCents > MAX_CENTS
    ) {
      fail("BAD_REQUEST", "Order total is outside the supported range");
    }
    const discountCents = cleanCents(args.discountCents, "Discount");
    let discountReason: string | undefined;
    if (discountCents > 0) {
      if (!staff.permissions.includes("carpets.discount")) {
        fail("FORBIDDEN", "Your role cannot give carpet discounts");
      }
      if (discountCents > beforeDiscountCents) {
        fail("BAD_REQUEST", "Discount cannot exceed the order total");
      }
      discountReason = requireText(
        args.discountReason ?? "",
        "Discount reason",
        200,
      );
    }
    const totalCents = beforeDiscountCents - discountCents;
    const pickupLocation = requireText(
      args.pickupLocation,
      "Pickup location",
      300,
    );
    const deliveryLocation = requireText(
      args.deliveryLocation,
      "Delivery location",
      300,
    );
    const number = await nextNumber(ctx, "CPO", staff.employee.workspaceId);
    const createdAt = new Date().toISOString();
    const orderId = await ctx.db.insert("carpetOrders", {
      workspaceId: staff.employee.workspaceId,
      number,
      branchId: args.branchId,
      customerId: customer._id,
      customerName: customer.fullName,
      customerPhone: customer.phone,
      pickupLocation,
      deliveryLocation,
      pickupDate: args.pickupDate,
      expectedCompletionDate: args.expectedCompletionDate,
      instructions: optionalText(args.instructions, "Instructions", 1000),
      carpetCount: prepared.length,
      itemsSubtotalCents,
      minimumOrderAdjustmentCents,
      transportFeeCents,
      discountCents,
      discountReason,
      totalCents,
      paidCents: 0,
      status: "registered",
      quoteStatus: "not_shared",
      createdAt,
      createdByName: staff.employee.fullName,
    });

    for (const item of prepared) {
      const trackingNumber = await nextNumber(
        ctx,
        "CAR",
        staff.employee.workspaceId,
      );
      const carpetId = await ctx.db.insert("carpets", {
        workspaceId: staff.employee.workspaceId,
        trackingNumber,
        orderId,
        branchId: args.branchId,
        customerId: customer._id,
        description: item.description,
        categoryKey: item.rule.categoryKey,
        category: item.rule.category,
        color: optionalText(item.input.color, "Carpet color", 60),
        condition: optionalText(item.input.condition, "Carpet condition", 500),
        length: item.input.length,
        width: item.input.width,
        unit: item.input.unit,
        areaSquareMeters: item.areaSquareMeters,
        cleaningMethodKey: item.rule.methodKey,
        cleaningMethod: item.rule.method,
        rateCentsPerSquareMeter: item.rule.rateCentsPerSquareMeter,
        minimumChargeCents: item.rule.minimumChargeCents,
        cleaningPriceCents: item.cleaningCents,
        extras: item.extras,
        totalCents: item.totalCents,
        status: "registered",
        stageKey: firstStage.key,
        stageName: firstStage.name,
        createdAt,
      });
      await ctx.db.insert("carpetStageHistory", {
        carpetId,
        orderId,
        branchId: args.branchId,
        toStageKey: firstStage.key,
        toStageName: firstStage.name,
        note: "Carpet received with order",
        changedAt: createdAt,
        changedByUserId: staff.user._id,
        changedByEmployeeId: staff.employee._id,
        changedByName: staff.employee.fullName,
      });
    }
    await logAudit(ctx, staff, {
      action: "carpetOrder.created",
      entityType: "carpetOrder",
      entityId: orderId,
      summary: `Registered ${number} for ${customer.fullName} with ${prepared.length} carpet(s)`,
      branchId: args.branchId,
    });
    return orderId;
  },
});
