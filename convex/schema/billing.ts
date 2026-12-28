import { defineTable } from "convex/server";
import { v } from "convex/values";

export const billingPaymentMethod = v.union(
  v.literal("cash"),
  v.literal("mpesa"),
  v.literal("bank"),
  v.literal("card"),
  v.literal("paystack"),
);

export const billingDivision = v.union(
  v.literal("car_wash"),
  v.literal("carpet_cleaning"),
  v.literal("general"),
);

export const billingTables = {
  billingSettings: defineTable({
    workspaceId: v.optional(v.id("workspaces")),
    taxName: v.string(),
    taxRateBps: v.number(),
    invoicePrefix: v.string(),
    receiptFooter: v.string(),
    logoUrl: v.optional(v.string()),
    enabledPaymentMethods: v.array(billingPaymentMethod),
  }).index("by_workspaceId", ["workspaceId"]),

  billingCatalog: defineTable({
    branchId: v.id("branches"),
    name: v.string(),
    description: v.optional(v.string()),
    kind: v.union(
      v.literal("service"),
      v.literal("package"),
      v.literal("product"),
    ),
    division: billingDivision,
    priceCents: v.number(),
    taxable: v.boolean(),
    active: v.boolean(),
  })
    .index("by_branchId_and_active", ["branchId", "active"])
    .index("by_branchId_and_name", ["branchId", "name"]),

  billingInvoices: defineTable({
    number: v.string(),
    branchId: v.id("branches"),
    division: billingDivision,
    customerId: v.optional(v.id("customers")),
    customerName: v.string(),
    customerPhone: v.optional(v.string()),
    items: v.array(
      v.object({
        catalogItemId: v.optional(v.id("billingCatalog")),
        name: v.string(),
        kind: v.union(
          v.literal("service"),
          v.literal("package"),
          v.literal("product"),
        ),
        quantity: v.number(),
        unitPriceCents: v.number(),
        discountCents: v.number(),
        taxable: v.boolean(),
        taxCents: v.number(),
        lineTotalCents: v.number(),
      }),
    ),
    subtotalCents: v.number(),
    discountCents: v.number(),
    discountReason: v.optional(v.string()),
    taxName: v.string(),
    taxRateBps: v.number(),
    taxCents: v.number(),
    totalCents: v.number(),
    paidCents: v.number(),
    refundedCents: v.number(),
    creditedCents: v.number(),
    status: v.union(
      v.literal("draft"),
      v.literal("issued"),
      v.literal("partial"),
      v.literal("paid"),
      v.literal("cancelled"),
    ),
    dueDate: v.optional(v.string()),
    creditReason: v.optional(v.string()),
    notes: v.optional(v.string()),
    createdByEmployeeId: v.id("employees"),
    createdByName: v.string(),
    createdAt: v.string(),
  })
    .index("by_number", ["number"])
    .index("by_branchId_and_createdAt", ["branchId", "createdAt"])
    .index("by_customerId_and_createdAt", ["customerId", "createdAt"])
    .index("by_branchId_and_status", ["branchId", "status"]),

  billingPayments: defineTable({
    invoiceId: v.id("billingInvoices"),
    branchId: v.id("branches"),
    shiftId: v.id("cashierShifts"),
    amountCents: v.number(),
    method: billingPaymentMethod,
    reference: v.optional(v.string()),
    referenceKey: v.optional(v.string()),
    receivedByEmployeeId: v.id("employees"),
    receivedByName: v.string(),
    receivedAt: v.string(),
    status: v.literal("posted"),
    refundedCents: v.number(),
  })
    .index("by_invoiceId", ["invoiceId"])
    .index("by_referenceKey", ["referenceKey"])
    .index("by_shiftId", ["shiftId"])
    .index("by_branchId_and_receivedAt", ["branchId", "receivedAt"]),

  billingRefunds: defineTable({
    paymentId: v.id("billingPayments"),
    invoiceId: v.id("billingInvoices"),
    shiftId: v.id("cashierShifts"),
    amountCents: v.number(),
    reason: v.string(),
    refundedByEmployeeId: v.id("employees"),
    refundedByName: v.string(),
    refundedAt: v.string(),
  })
    .index("by_invoiceId", ["invoiceId"])
    .index("by_shiftId", ["shiftId"])
    .index("by_refundedAt", ["refundedAt"]),

  billingCreditNotes: defineTable({
    number: v.string(),
    invoiceId: v.id("billingInvoices"),
    branchId: v.id("branches"),
    amountCents: v.number(),
    reason: v.string(),
    createdByEmployeeId: v.id("employees"),
    createdByName: v.string(),
    createdAt: v.string(),
  })
    .index("by_invoiceId", ["invoiceId"])
    .index("by_branchId_and_createdAt", ["branchId", "createdAt"]),

  cashierShifts: defineTable({
    branchId: v.id("branches"),
    cashierEmployeeId: v.id("employees"),
    cashierName: v.string(),
    status: v.union(
      v.literal("open"),
      v.literal("pending_approval"),
      v.literal("approved"),
      v.literal("rejected"),
    ),
    openingFloatCents: v.number(),
    cashReceivedCents: v.number(),
    cashRefundedCents: v.number(),
    nonCashReceivedCents: v.number(),
    nonCashRefundedCents: v.number(),
    expectedCashCents: v.optional(v.number()),
    countedCashCents: v.optional(v.number()),
    cashVarianceCents: v.optional(v.number()),
    openedAt: v.string(),
    closedAt: v.optional(v.string()),
    closeNote: v.optional(v.string()),
    approvedByName: v.optional(v.string()),
    approvedAt: v.optional(v.string()),
    approvalNote: v.optional(v.string()),
  })
    .index("by_cashierEmployeeId_and_status", ["cashierEmployeeId", "status"])
    .index("by_branchId_and_status", ["branchId", "status"]),

  mpesaStkRequests: defineTable({
    invoiceId: v.id("billingInvoices"),
    shiftId: v.id("cashierShifts"),
    branchId: v.id("branches"),
    amountCents: v.number(),
    phone: v.string(),
    merchantRequestId: v.string(),
    checkoutRequestId: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("succeeded"),
      v.literal("failed"),
    ),
    resultCode: v.optional(v.number()),
    resultDescription: v.optional(v.string()),
    mpesaReceipt: v.optional(v.string()),
    createdByEmployeeId: v.id("employees"),
    createdAt: v.string(),
    completedAt: v.optional(v.string()),
  })
    .index("by_checkoutRequestId", ["checkoutRequestId"])
    // Keep creation-time ordering for latestStkRequest; the compound index groups by status first.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_invoiceId", ["invoiceId"])
    .index("by_invoiceId_and_status", ["invoiceId", "status"])
    .index("by_shiftId_and_status", ["shiftId", "status"]),

  paystackRequests: defineTable({
    invoiceId: v.id("billingInvoices"),
    branchId: v.id("branches"),
    shiftId: v.id("cashierShifts"),
    amountCents: v.number(),
    currency: v.string(),
    email: v.string(),
    reference: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("succeeded"),
      v.literal("failed"),
      v.literal("review"),
    ),
    authorizationUrl: v.optional(v.string()),
    resultDescription: v.optional(v.string()),
    transactionId: v.optional(v.string()),
    channel: v.optional(v.string()),
    createdByEmployeeId: v.id("employees"),
    createdAt: v.string(),
    completedAt: v.optional(v.string()),
  })
    .index("by_reference", ["reference"])
    // Keep creation-time ordering for latestPaystackRequest.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_invoiceId", ["invoiceId"])
    .index("by_invoiceId_and_status", ["invoiceId", "status"])
    .index("by_shiftId_and_status", ["shiftId", "status"]),
};
