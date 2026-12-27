import { defineTable } from "convex/server";
import { v } from "convex/values";

export const carpetExtraKind = v.union(
  v.literal("treatment"),
  v.literal("special_handling"),
);

export const carpetMeasurementUnit = v.union(v.literal("m"), v.literal("ft"));

export const carpetTables = {
  carpetPricingRules: defineTable({
    branchId: v.id("branches"),
    categoryKey: v.string(),
    category: v.string(),
    methodKey: v.string(),
    method: v.string(),
    rateCentsPerSquareMeter: v.number(),
    minimumChargeCents: v.number(),
    active: v.boolean(),
  }).index("by_branchId_and_categoryKey_and_methodKey", [
    "branchId",
    "categoryKey",
    "methodKey",
  ]),

  carpetExtras: defineTable({
    branchId: v.id("branches"),
    key: v.string(),
    name: v.string(),
    kind: carpetExtraKind,
    priceCents: v.number(),
    active: v.boolean(),
  }).index("by_branchId_and_kind_and_key", ["branchId", "kind", "key"]),

  carpetSettings: defineTable({
    branchId: v.id("branches"),
    transportFeeCents: v.number(),
    minimumOrderCents: v.number(),
  }).index("by_branchId", ["branchId"]),

  carpetOrders: defineTable({
    number: v.string(),
    branchId: v.id("branches"),
    customerId: v.id("customers"),
    customerName: v.string(),
    customerPhone: v.string(),
    pickupLocation: v.string(),
    deliveryLocation: v.string(),
    pickupDate: v.string(),
    expectedCompletionDate: v.string(),
    instructions: v.optional(v.string()),
    carpetCount: v.number(),
    itemsSubtotalCents: v.number(),
    minimumOrderAdjustmentCents: v.number(),
    transportFeeCents: v.number(),
    discountCents: v.number(),
    discountReason: v.optional(v.string()),
    totalCents: v.number(),
    status: v.literal("registered"),
    createdAt: v.string(),
    createdByName: v.string(),
  })
    .index("by_number", ["number"])
    .index("by_branchId", ["branchId"])
    .index("by_customerId", ["customerId"]),

  carpets: defineTable({
    trackingNumber: v.string(),
    orderId: v.id("carpetOrders"),
    branchId: v.id("branches"),
    customerId: v.id("customers"),
    description: v.string(),
    categoryKey: v.string(),
    category: v.string(),
    color: v.optional(v.string()),
    condition: v.optional(v.string()),
    length: v.number(),
    width: v.number(),
    unit: carpetMeasurementUnit,
    areaSquareMeters: v.number(),
    cleaningMethodKey: v.string(),
    cleaningMethod: v.string(),
    rateCentsPerSquareMeter: v.number(),
    minimumChargeCents: v.number(),
    cleaningPriceCents: v.number(),
    extras: v.array(
      v.object({
        name: v.string(),
        kind: carpetExtraKind,
        priceCents: v.number(),
      }),
    ),
    totalCents: v.number(),
    status: v.literal("registered"),
    createdAt: v.string(),
  })
    .index("by_trackingNumber", ["trackingNumber"])
    .index("by_orderId", ["orderId"])
    .index("by_branchId", ["branchId"])
    .index("by_customerId", ["customerId"]),
};
