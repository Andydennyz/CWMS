import { defineTable } from "convex/server";
import { v } from "convex/values";

export const financePaymentMethod = v.union(
  v.literal("cash"),
  v.literal("mpesa"),
  v.literal("bank"),
  v.literal("card"),
);

export const financeTables = {
  financeBills: defineTable({
    number: v.string(),
    branchId: v.id("branches"),
    kind: v.union(v.literal("expense"), v.literal("supplier_bill")),
    category: v.string(),
    description: v.string(),
    payeeName: v.string(),
    supplierId: v.optional(v.id("inventorySuppliers")),
    purchaseOrderId: v.optional(v.id("inventoryPurchaseOrders")),
    supplierInvoiceNumber: v.optional(v.string()),
    amountCents: v.number(),
    paidCents: v.number(),
    dueDate: v.optional(v.string()),
    status: v.union(
      v.literal("pending_approval"),
      v.literal("approved"),
      v.literal("partially_paid"),
      v.literal("paid"),
      v.literal("rejected"),
    ),
    createdAt: v.string(),
    createdByEmployeeId: v.id("employees"),
    createdByName: v.string(),
    approvedAt: v.optional(v.string()),
    approvedByEmployeeId: v.optional(v.id("employees")),
    approvedByName: v.optional(v.string()),
    approvalNote: v.optional(v.string()),
    rejectedAt: v.optional(v.string()),
    rejectedByName: v.optional(v.string()),
    rejectionReason: v.optional(v.string()),
  })
    .index("by_number", ["number"])
    .index("by_branchId_and_createdAt", ["branchId", "createdAt"])
    .index("by_branchId_and_status", ["branchId", "status"])
    .index("by_branchId_and_dueDate", ["branchId", "dueDate"]),

  financeBillPayments: defineTable({
    billId: v.id("financeBills"),
    branchId: v.id("branches"),
    amountCents: v.number(),
    method: financePaymentMethod,
    reference: v.optional(v.string()),
    referenceKey: v.optional(v.string()),
    paidAt: v.string(),
    paidByEmployeeId: v.id("employees"),
    paidByName: v.string(),
  })
    .index("by_billId", ["billId"])
    .index("by_branchId_and_paidAt", ["branchId", "paidAt"])
    .index("by_referenceKey", ["referenceKey"]),

  financeReconciliations: defineTable({
    branchId: v.id("branches"),
    accountName: v.string(),
    statementStart: v.string(),
    statementEnd: v.string(),
    openingBalanceCents: v.number(),
    closingBalanceCents: v.number(),
    status: v.union(v.literal("open"), v.literal("completed")),
    createdAt: v.string(),
    createdByEmployeeId: v.id("employees"),
    createdByName: v.string(),
    completedAt: v.optional(v.string()),
    completedByName: v.optional(v.string()),
    varianceCents: v.optional(v.number()),
    varianceNote: v.optional(v.string()),
    unmatchedCount: v.optional(v.number()),
  })
    .index("by_branchId_and_createdAt", ["branchId", "createdAt"])
    .index("by_branchId_and_status", ["branchId", "status"]),

  financeReconciliationMatches: defineTable({
    branchId: v.id("branches"),
    reconciliationId: v.id("financeReconciliations"),
    sourceKey: v.string(),
    amountCents: v.number(),
    direction: v.union(v.literal("inflow"), v.literal("outflow")),
    occurredAt: v.string(),
    description: v.string(),
    matchedAt: v.string(),
    matchedByName: v.string(),
  })
    .index("by_reconciliationId", ["reconciliationId"])
    .index("by_branchId_and_sourceKey", ["branchId", "sourceKey"]),
};
