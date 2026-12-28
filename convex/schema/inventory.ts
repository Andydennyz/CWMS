import { defineTable } from "convex/server";
import { v } from "convex/values";

export const inventoryTables = {
  inventoryProducts: defineTable({
    branchId: v.id("branches"),
    name: v.string(),
    description: v.optional(v.string()),
    sku: v.string(),
    barcode: v.optional(v.string()),
    unit: v.string(),
    onHand: v.number(),
    reorderLevel: v.number(),
    linkedCatalogItemId: v.optional(v.id("billingCatalog")),
    active: v.boolean(),
  })
    .index("by_branchId_and_sku", ["branchId", "sku"])
    .index("by_branchId_and_barcode", ["branchId", "barcode"])
    .index("by_branchId_and_linkedCatalogItemId", [
      "branchId",
      "linkedCatalogItemId",
    ]),

  inventorySuppliers: defineTable({
    branchId: v.id("branches"),
    name: v.string(),
    contactName: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    address: v.optional(v.string()),
    active: v.boolean(),
  }).index("by_branchId", ["branchId"]),

  inventoryPurchaseOrders: defineTable({
    number: v.string(),
    branchId: v.id("branches"),
    supplierId: v.id("inventorySuppliers"),
    supplierName: v.string(),
    status: v.union(
      v.literal("ordered"),
      v.literal("partially_received"),
      v.literal("received"),
      v.literal("cancelled"),
    ),
    items: v.array(
      v.object({
        productId: v.id("inventoryProducts"),
        productName: v.string(),
        sku: v.string(),
        unit: v.string(),
        quantity: v.number(),
        receivedQuantity: v.number(),
        unitCostCents: v.number(),
      }),
    ),
    notes: v.optional(v.string()),
    createdAt: v.string(),
    createdByEmployeeId: v.id("employees"),
    createdByName: v.string(),
  })
    .index("by_branchId_and_createdAt", ["branchId", "createdAt"])
    .index("by_number", ["number"]),

  inventoryMovements: defineTable({
    branchId: v.id("branches"),
    productId: v.id("inventoryProducts"),
    productName: v.string(),
    type: v.union(
      v.literal("adjustment"),
      v.literal("purchase"),
      v.literal("consumption"),
      v.literal("pos_sale"),
    ),
    quantityChange: v.number(),
    quantityAfter: v.number(),
    reason: v.string(),
    referenceType: v.optional(v.string()),
    referenceId: v.optional(v.string()),
    at: v.string(),
    employeeId: v.id("employees"),
    employeeName: v.string(),
  })
    .index("by_branchId_and_at", ["branchId", "at"])
    .index("by_productId_and_at", ["productId", "at"])
    .index("by_branchId_and_referenceType_and_referenceId", [
      "branchId",
      "referenceType",
      "referenceId",
    ]),

  inventoryConsumptionRules: defineTable({
    branchId: v.id("branches"),
    productId: v.id("inventoryProducts"),
    workflow: v.union(v.literal("car_wash"), v.literal("carpet")),
    washServiceId: v.optional(v.id("washServices")),
    stageKey: v.optional(v.string()),
    quantity: v.number(),
    active: v.boolean(),
  })
    .index("by_branchId_and_workflow", ["branchId", "workflow"])
    .index("by_branchId_and_productId", ["branchId", "productId"]),

  inventoryApplications: defineTable({
    branchId: v.id("branches"),
    sourceKey: v.string(),
    appliedAt: v.string(),
    appliedByEmployeeId: v.id("employees"),
    appliedByName: v.string(),
  }).index("by_branchId_and_sourceKey", ["branchId", "sourceKey"]),
};
