import { defineTable } from "convex/server";
import { v } from "convex/values";
import { carpetQualityChecklist } from "./carpetWorkflow";
import { financePaymentMethod } from "./finance";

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
    workspaceId: v.optional(v.id("workspaces")),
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
    paidCents: v.optional(v.number()),
    status: v.literal("registered"),
    quoteStatus: v.optional(
      v.union(
        v.literal("not_shared"),
        v.literal("pending"),
        v.literal("approved"),
        v.literal("declined"),
      ),
    ),
    quoteTokenHash: v.optional(v.string()),
    quoteExpiresAt: v.optional(v.number()),
    quoteRespondedAt: v.optional(v.string()),
    quoteResponseNote: v.optional(v.string()),
    createdAt: v.string(),
    createdByName: v.string(),
  })
    .index("by_number", ["number"])
    .index("by_workspaceId_and_number", ["workspaceId", "number"])
    // Workspace order lists use creation-time ordering; the compound index orders by number.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_workspaceId", ["workspaceId"])
    .index("by_branchId_and_createdAt", ["branchId", "createdAt"])
    // Keep creation-time ordering for the carpet order list.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_branchId", ["branchId"])
    .index("by_customerId", ["customerId"])
    .index("by_quoteTokenHash", ["quoteTokenHash"]),

  carpetPayments: defineTable({
    orderId: v.id("carpetOrders"),
    branchId: v.id("branches"),
    amountCents: v.number(),
    method: financePaymentMethod,
    reference: v.optional(v.string()),
    referenceKey: v.optional(v.string()),
    receivedAt: v.string(),
    receivedByEmployeeId: v.id("employees"),
    receivedByName: v.string(),
  })
    .index("by_orderId", ["orderId"])
    .index("by_referenceKey", ["referenceKey"])
    .index("by_branchId_and_receivedAt", ["branchId", "receivedAt"]),

  carpets: defineTable({
    workspaceId: v.optional(v.id("workspaces")),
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
    stageKey: v.optional(v.string()),
    stageName: v.optional(v.string()),
    createdAt: v.string(),
  })
    .index("by_trackingNumber", ["trackingNumber"])
    .index("by_workspaceId_and_trackingNumber", [
      "workspaceId",
      "trackingNumber",
    ])
    // Migration batches scan workspace carpets in creation-time order.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_workspaceId", ["workspaceId"])
    .index("by_orderId", ["orderId"])
    // Keep creation-time ordering for the processing list; the compound index
    // orders by stageKey and therefore cannot provide the same pagination order.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_branchId", ["branchId"])
    .index("by_branchId_and_stageKey", ["branchId", "stageKey"])
    .index("by_stageKey", ["stageKey"])
    .index("by_customerId", ["customerId"]),

  carpetWorkflowSettings: defineTable({
    branchId: v.id("branches"),
    stages: v.array(v.object({ key: v.string(), name: v.string() })),
  }).index("by_branchId", ["branchId"]),

  carpetStageHistory: defineTable({
    carpetId: v.id("carpets"),
    orderId: v.id("carpetOrders"),
    branchId: v.id("branches"),
    fromStageKey: v.optional(v.string()),
    fromStageName: v.optional(v.string()),
    toStageKey: v.string(),
    toStageName: v.string(),
    note: v.optional(v.string()),
    changedAt: v.string(),
    changedByUserId: v.id("users"),
    changedByEmployeeId: v.id("employees"),
    changedByName: v.string(),
  })
    .index("by_carpetId", ["carpetId"])
    // Keep branch-only reads ordered by creation time for existing callers.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_branchId", ["branchId"])
    .index("by_branchId_and_changedAt", ["branchId", "changedAt"]),

  carpetInspections: defineTable({
    carpetId: v.id("carpets"),
    orderId: v.id("carpetOrders"),
    branchId: v.id("branches"),
    checklist: carpetQualityChecklist,
    result: v.union(v.literal("passed"), v.literal("failed")),
    note: v.optional(v.string()),
    returnedToStageKey: v.optional(v.string()),
    returnedToStageName: v.optional(v.string()),
    inspectedAt: v.string(),
    inspectedByUserId: v.id("users"),
    inspectedByEmployeeId: v.id("employees"),
    inspectedByName: v.string(),
  })
    .index("by_carpetId", ["carpetId"])
    .index("by_branchId", ["branchId"]),

  carpetPhotos: defineTable({
    carpetId: v.id("carpets"),
    orderId: v.id("carpetOrders"),
    branchId: v.id("branches"),
    storageId: v.id("_storage"),
    kind: v.union(v.literal("before"), v.literal("after")),
    caption: v.optional(v.string()),
    contentType: v.string(),
    sizeBytes: v.number(),
    uploadedAt: v.string(),
    uploadedByUserId: v.id("users"),
    uploadedByEmployeeId: v.id("employees"),
    uploadedByName: v.string(),
  })
    .index("by_carpetId", ["carpetId"])
    .index("by_storageId", ["storageId"])
    .index("by_branchId", ["branchId"]),

  carpetPhotoUploads: defineTable({
    carpetId: v.id("carpets"),
    branchId: v.id("branches"),
    employeeId: v.id("employees"),
    storageId: v.optional(v.id("_storage")),
    expiresAt: v.number(),
  }).index("by_employeeId", ["employeeId"]),
};
