import { v, type Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { assertBranch } from "./lib/customers";
import {
  branchScope,
  requirePermission,
  requireStaff,
  type Staff,
} from "./lib/access";
import { logAudit } from "./lib/audit";
import { bumpCounter } from "./lib/counters";
import { fail, optionalText, requireText } from "./lib/errors";
import { consumeInvoiceProducts } from "./lib/inventory";
import { billingDivision, billingPaymentMethod } from "./schema/billing";

const defaultMethods = ["cash", "mpesa", "bank", "card", "paystack"] as const;
const DEFAULT_SETTINGS = {
  taxName: "Tax",
  taxRateBps: 0,
  invoicePrefix: "INV",
  receiptFooter: "Thank you for your business.",
  enabledPaymentMethods: [...defaultMethods],
};

const settingsFor = async (
  ctx: QueryCtx | MutationCtx,
  workspaceId?: Id<"workspaces">,
) =>
  (workspaceId
    ? await ctx.db
        .query("billingSettings")
        .withIndex("by_workspaceId", (q) => q.eq("workspaceId", workspaceId))
        .first()
    : await ctx.db.query("billingSettings").first()) ?? DEFAULT_SETTINGS;

function assertBranchSelection(staff: Staff, branchId?: Id<"branches">) {
  const scoped = branchScope(staff, branchId);
  if (!scoped) fail("BAD_REQUEST", "Choose a branch");
  return scoped;
}

async function requirePosStaff(ctx: QueryCtx) {
  const staff = await requireStaff(ctx);
  if (
    !staff.permissions.includes("pos.view") &&
    !staff.permissions.includes("pos.checkout")
  ) {
    fail("FORBIDDEN", "Your role does not allow POS access");
  }
  return staff;
}

async function requireOpenShift(
  ctx: MutationCtx,
  staff: Staff,
  branchId: Id<"branches">,
) {
  const shift = await ctx.db
    .query("cashierShifts")
    .withIndex("by_cashierEmployeeId_and_status", (q) =>
      q.eq("cashierEmployeeId", staff.employee._id).eq("status", "open"),
    )
    .first();
  if (!shift || shift.branchId !== branchId) {
    fail(
      "BAD_REQUEST",
      "Open a cashier shift for this branch before taking payment",
    );
  }
  return shift;
}

async function invoiceForStaff(
  ctx: QueryCtx | MutationCtx,
  staff: Staff,
  invoiceId: Id<"billingInvoices">,
) {
  const invoice = await ctx.db.get("billingInvoices", invoiceId);
  if (!invoice) fail("NOT_FOUND", "Invoice not found");
  branchScope(staff, invoice.branchId);
  return invoice;
}

function balanceOf(
  invoice: Pick<
    Doc<"billingInvoices">,
    "totalCents" | "creditedCents" | "paidCents" | "refundedCents"
  >,
) {
  return Math.max(
    0,
    invoice.totalCents -
      invoice.creditedCents -
      invoice.paidCents +
      invoice.refundedCents,
  );
}

function paymentStatus(
  totalCents: number,
  creditedCents: number,
  paidCents: number,
  refundedCents: number,
): "issued" | "partial" | "paid" {
  const balance = totalCents - creditedCents - paidCents + refundedCents;
  if (balance <= 0) return "paid";
  return paidCents > refundedCents ? "partial" : "issued";
}

async function nextBillingNumber(
  ctx: MutationCtx,
  sequence: "invoice" | "creditNote",
  prefix: string,
  workspaceId?: Id<"workspaces">,
): Promise<string> {
  const number = await bumpCounter(
    ctx,
    `sequence:billing:${sequence}`,
    1,
    workspaceId,
  );
  return `${prefix}-${String(number).padStart(6, "0")}`;
}

function requireEmail(value: string) {
  const email = requireText(value, "Customer email", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail("BAD_REQUEST", "Enter a valid customer email address");
  }
  return email;
}

async function createPaystackRequest(
  ctx: MutationCtx,
  staff: Staff,
  invoice: Doc<"billingInvoices">,
  shift: Doc<"cashierShifts">,
  amountCents: number,
  email: string,
) {
  const currency =
    (staff.employee.workspaceId
      ? await ctx.db
          .query("businessSettings")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", staff.employee.workspaceId),
          )
          .first()
      : await ctx.db.query("businessSettings").first()
    )?.currency?.toUpperCase() ?? "KES";
  if (!["KES", "NGN", "GHS", "ZAR", "USD", "XOF"].includes(currency)) {
    fail(
      "BAD_REQUEST",
      `Paystack does not support the configured ${currency} currency`,
    );
  }
  const reference = `CWMS-${crypto.randomUUID()}`;
  const requestId = await ctx.db.insert("paystackRequests", {
    invoiceId: invoice._id,
    branchId: invoice.branchId,
    shiftId: shift._id,
    amountCents,
    currency,
    email: requireEmail(email),
    reference,
    status: "pending",
    createdByEmployeeId: staff.employee._id,
    createdAt: new Date().toISOString(),
  });
  await ctx.scheduler.runAfter(0, internal.paystack.initializeCheckout, {
    requestId,
  });
  return requestId;
}

async function pendingInvoiceGateway(
  ctx: QueryCtx | MutationCtx,
  invoiceId: Id<"billingInvoices">,
) {
  const pendingStk = await ctx.db
    .query("mpesaStkRequests")
    .withIndex("by_invoiceId_and_status", (q) =>
      q.eq("invoiceId", invoiceId).eq("status", "pending"),
    )
    .first();
  if (pendingStk) return "M-Pesa";
  const pendingPaystack = await ctx.db
    .query("paystackRequests")
    .withIndex("by_invoiceId_and_status", (q) =>
      q.eq("invoiceId", invoiceId).eq("status", "pending"),
    )
    .first();
  if (pendingPaystack) return "Paystack";
  const reviewPaystack = await ctx.db
    .query("paystackRequests")
    .withIndex("by_invoiceId_and_status", (q) =>
      q.eq("invoiceId", invoiceId).eq("status", "review"),
    )
    .first();
  return reviewPaystack ? "Paystack reconciliation" : null;
}

async function recordPayment(
  ctx: MutationCtx,
  staff: Staff,
  invoice: Doc<"billingInvoices">,
  shiftId: Id<"cashierShifts">,
  payment: {
    amountCents: number;
    method: Infer<typeof billingPaymentMethod>;
    reference?: string;
  },
) {
  if (payment.method === "paystack") {
    fail(
      "BAD_REQUEST",
      "Paystack payments must be completed through hosted checkout",
    );
  }
  if (!Number.isSafeInteger(payment.amountCents) || payment.amountCents <= 0) {
    fail("BAD_REQUEST", "Payment amount must be above zero");
  }
  if (payment.amountCents > balanceOf(invoice)) {
    fail("BAD_REQUEST", "Payment cannot be more than the invoice balance");
  }
  const settings = await settingsFor(ctx, staff.employee.workspaceId);
  if (!settings.enabledPaymentMethods.includes(payment.method)) {
    fail("BAD_REQUEST", "This payment method is disabled in billing settings");
  }
  let reference = optionalText(payment.reference, "Payment reference", 80);
  if (payment.method !== "cash" && !reference) {
    fail("BAD_REQUEST", "Enter the transaction reference");
  }
  let referenceKey: string | undefined;
  if (reference) {
    reference = reference.toUpperCase().replace(/\s/g, "");
    if (payment.method === "mpesa" && !/^[A-Z0-9]{10}$/.test(reference)) {
      fail("BAD_REQUEST", "An M-Pesa receipt code has 10 letters and numbers");
    }
    referenceKey = `${payment.method}:${reference}`;
    const duplicate = await ctx.db
      .query("billingPayments")
      .withIndex("by_referenceKey", (q) => q.eq("referenceKey", referenceKey))
      .first();
    if (duplicate)
      fail("CONFLICT", "This transaction reference is already recorded");
    const existingWashPayments = await ctx.db
      .query("payments")
      .withIndex("by_referenceKey", (q) => q.eq("referenceKey", referenceKey))
      .take(20);
    if (existingWashPayments.some((row) => row.status === "posted")) {
      fail(
        "CONFLICT",
        "This transaction reference is already recorded on a car-wash payment",
      );
    }
  }

  const receivedAt = new Date().toISOString();
  await ctx.db.insert("billingPayments", {
    invoiceId: invoice._id,
    branchId: invoice.branchId,
    shiftId,
    amountCents: payment.amountCents,
    method: payment.method,
    reference,
    referenceKey,
    receivedByEmployeeId: staff.employee._id,
    receivedByName: staff.employee.fullName,
    receivedAt,
    status: "posted",
    refundedCents: 0,
  });
  const paidCents = invoice.paidCents + payment.amountCents;
  await ctx.db.patch("billingInvoices", invoice._id, {
    paidCents,
    status: paymentStatus(
      invoice.totalCents,
      invoice.creditedCents,
      paidCents,
      invoice.refundedCents,
    ),
  });
  const shift = await ctx.db.get("cashierShifts", shiftId);
  if (!shift || shift.status !== "open")
    fail("CONFLICT", "Cashier shift is not open");
  const isCash = payment.method === "cash";
  await ctx.db.patch("cashierShifts", shiftId, {
    cashReceivedCents:
      shift.cashReceivedCents + (isCash ? payment.amountCents : 0),
    nonCashReceivedCents:
      shift.nonCashReceivedCents + (isCash ? 0 : payment.amountCents),
  });
  return receivedAt;
}

export const settings = query({
  args: {},
  handler: async (ctx) => {
    const staff = await requirePosStaff(ctx);
    const saved = staff.employee.workspaceId
      ? await ctx.db
          .query("billingSettings")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", staff.employee.workspaceId),
          )
          .first()
      : await ctx.db.query("billingSettings").first();
    const business = staff.employee.workspaceId
      ? await ctx.db
          .query("businessSettings")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", staff.employee.workspaceId),
          )
          .first()
      : await ctx.db.query("businessSettings").first();
    return {
      ...(saved ?? DEFAULT_SETTINGS),
      logoUrl: saved?.logoUrl,
      currency: business?.currency ?? "KES",
    };
  },
});

export const saveSettings = mutation({
  args: {
    taxName: v.string(),
    taxRateBps: v.number(),
    invoicePrefix: v.string(),
    receiptFooter: v.string(),
    logoUrl: v.optional(v.string()),
    enabledPaymentMethods: v.array(billingPaymentMethod),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "billing.configure");
    const taxName = requireText(args.taxName, "Tax name", 40);
    if (
      !Number.isInteger(args.taxRateBps) ||
      args.taxRateBps < 0 ||
      args.taxRateBps > 10000
    ) {
      fail("BAD_REQUEST", "Tax rate must be between 0 and 100 percent");
    }
    const invoicePrefix = requireText(args.invoicePrefix, "Invoice prefix", 8)
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, "");
    if (!invoicePrefix || !/^[A-Z0-9][A-Z0-9-]*$/.test(invoicePrefix)) {
      fail(
        "BAD_REQUEST",
        "Invoice prefix can contain letters, numbers and hyphens",
      );
    }
    const receiptFooter =
      optionalText(args.receiptFooter, "Receipt footer", 240) ?? "";
    const logoUrl = optionalText(args.logoUrl, "Logo URL", 500);
    if (logoUrl && !/^https:\/\//i.test(logoUrl)) {
      fail("BAD_REQUEST", "Logo URL must use HTTPS");
    }
    const enabledPaymentMethods = [...new Set(args.enabledPaymentMethods)];
    if (enabledPaymentMethods.length === 0) {
      fail("BAD_REQUEST", "Enable at least one payment method");
    }
    const record = {
      taxName,
      taxRateBps: args.taxRateBps,
      invoicePrefix,
      receiptFooter,
      logoUrl,
      enabledPaymentMethods,
    };
    const current = staff.employee.workspaceId
      ? await ctx.db
          .query("billingSettings")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", staff.employee.workspaceId),
          )
          .first()
      : await ctx.db.query("billingSettings").first();
    const fields = {
      ...record,
      workspaceId: staff.employee.workspaceId,
    };
    if (current) await ctx.db.patch("billingSettings", current._id, record);
    else await ctx.db.insert("billingSettings", fields);
    await logAudit(ctx, staff, {
      action: "billing.settingsUpdated",
      entityType: "billingInvoice",
      entityId: "settings",
      summary: "Updated POS and billing settings",
    });
    return null;
  },
});

export const catalog = query({
  args: { branchId: v.optional(v.id("branches")) },
  handler: async (ctx, args) => {
    const staff = await requirePosStaff(ctx);
    const branchId = assertBranchSelection(staff, args.branchId);
    return await ctx.db
      .query("billingCatalog")
      .withIndex("by_branchId_and_active", (q) =>
        q.eq("branchId", branchId).eq("active", true),
      )
      .take(200);
  },
});

export const catalogManagement = query({
  args: { branchId: v.optional(v.id("branches")) },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "billing.catalog");
    const branchId = assertBranchSelection(staff, args.branchId);
    return await ctx.db
      .query("billingCatalog")
      .withIndex("by_branchId_and_name", (q) => q.eq("branchId", branchId))
      .take(200);
  },
});

export const saveCatalogItem = mutation({
  args: {
    itemId: v.optional(v.id("billingCatalog")),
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
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "billing.catalog");
    await assertBranch(ctx, staff, args.branchId);
    const name = requireText(args.name, "Name", 100);
    if (!Number.isSafeInteger(args.priceCents) || args.priceCents < 0) {
      fail("BAD_REQUEST", "Price must be a non-negative amount in cents");
    }
    const values = {
      branchId: args.branchId,
      name,
      description: optionalText(args.description, "Description", 300),
      kind: args.kind,
      division: args.division,
      priceCents: args.priceCents,
      taxable: args.taxable,
      active: args.active,
    };
    if (args.itemId) {
      const current = await ctx.db.get("billingCatalog", args.itemId);
      if (!current) fail("NOT_FOUND", "Catalog item not found");
      branchScope(staff, current.branchId);
      if (current.branchId !== args.branchId) {
        fail("BAD_REQUEST", "Catalog items cannot be moved between branches");
      }
      await ctx.db.patch("billingCatalog", current._id, values);
      await logAudit(ctx, staff, {
        action: "billing.catalogUpdated",
        entityType: "billingCatalog",
        entityId: current._id,
        summary: `Updated POS item ${name}`,
        branchId: args.branchId,
      });
      return current._id;
    }
    const id = await ctx.db.insert("billingCatalog", values);
    await logAudit(ctx, staff, {
      action: "billing.catalogCreated",
      entityType: "billingCatalog",
      entityId: id,
      summary: `Created POS item ${name}`,
      branchId: args.branchId,
    });
    return id;
  },
});

export const openShift = mutation({
  args: { branchId: v.id("branches"), openingFloatCents: v.number() },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "billing.shifts");
    await assertBranch(ctx, staff, args.branchId);
    if (
      !Number.isSafeInteger(args.openingFloatCents) ||
      args.openingFloatCents < 0
    ) {
      fail("BAD_REQUEST", "Opening float must be zero or more");
    }
    const existing = await ctx.db
      .query("cashierShifts")
      .withIndex("by_cashierEmployeeId_and_status", (q) =>
        q.eq("cashierEmployeeId", staff.employee._id).eq("status", "open"),
      )
      .first();
    if (existing) fail("CONFLICT", "Close your current cashier shift first");
    const pendingApproval = await ctx.db
      .query("cashierShifts")
      .withIndex("by_cashierEmployeeId_and_status", (q) =>
        q
          .eq("cashierEmployeeId", staff.employee._id)
          .eq("status", "pending_approval"),
      )
      .first();
    const rejected = await ctx.db
      .query("cashierShifts")
      .withIndex("by_cashierEmployeeId_and_status", (q) =>
        q.eq("cashierEmployeeId", staff.employee._id).eq("status", "rejected"),
      )
      .first();
    if (pendingApproval || rejected) {
      fail(
        "CONFLICT",
        "Resolve your previous cashier shift before opening another",
      );
    }
    const openedAt = new Date().toISOString();
    return await ctx.db.insert("cashierShifts", {
      branchId: args.branchId,
      cashierEmployeeId: staff.employee._id,
      cashierName: staff.employee.fullName,
      status: "open",
      openingFloatCents: args.openingFloatCents,
      cashReceivedCents: 0,
      cashRefundedCents: 0,
      nonCashReceivedCents: 0,
      nonCashRefundedCents: 0,
      openedAt,
    });
  },
});

export const myShift = query({
  args: {},
  handler: async (ctx) => {
    const staff = await requirePermission(ctx, "billing.shifts");
    const open = await ctx.db
      .query("cashierShifts")
      .withIndex("by_cashierEmployeeId_and_status", (q) =>
        q.eq("cashierEmployeeId", staff.employee._id).eq("status", "open"),
      )
      .first();
    if (open) return open;
    return await ctx.db
      .query("cashierShifts")
      .withIndex("by_cashierEmployeeId_and_status", (q) =>
        q.eq("cashierEmployeeId", staff.employee._id).eq("status", "rejected"),
      )
      .first();
  },
});

export const closeShift = mutation({
  args: {
    shiftId: v.id("cashierShifts"),
    countedCashCents: v.number(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "billing.shifts");
    const shift = await ctx.db.get("cashierShifts", args.shiftId);
    if (!shift) fail("NOT_FOUND", "Cashier shift not found");
    branchScope(staff, shift.branchId);
    if (
      shift.cashierEmployeeId !== staff.employee._id ||
      shift.status !== "open"
    ) {
      fail("FORBIDDEN", "Only the cashier can close their open shift");
    }
    const pendingStk = await ctx.db
      .query("mpesaStkRequests")
      .withIndex("by_shiftId_and_status", (q) =>
        q.eq("shiftId", shift._id).eq("status", "pending"),
      )
      .first();
    const pendingPaystack = await ctx.db
      .query("paystackRequests")
      .withIndex("by_shiftId_and_status", (q) =>
        q.eq("shiftId", shift._id).eq("status", "pending"),
      )
      .first();
    const reviewPaystack = await ctx.db
      .query("paystackRequests")
      .withIndex("by_shiftId_and_status", (q) =>
        q.eq("shiftId", shift._id).eq("status", "review"),
      )
      .first();
    if (pendingStk || pendingPaystack || reviewPaystack) {
      fail(
        "BAD_REQUEST",
        "Wait for pending online payments before closing the shift",
      );
    }
    if (
      !Number.isSafeInteger(args.countedCashCents) ||
      args.countedCashCents < 0
    ) {
      fail("BAD_REQUEST", "Counted cash must be zero or more");
    }
    const expectedCashCents =
      shift.openingFloatCents +
      shift.cashReceivedCents -
      shift.cashRefundedCents;
    const cashVarianceCents = args.countedCashCents - expectedCashCents;
    const note = optionalText(args.note, "Reconciliation note", 300);
    if (cashVarianceCents !== 0 && !note) {
      fail(
        "BAD_REQUEST",
        "Explain the cash variance before submitting reconciliation",
      );
    }
    const closedAt = new Date().toISOString();
    await ctx.db.patch("cashierShifts", shift._id, {
      status: "pending_approval",
      expectedCashCents,
      countedCashCents: args.countedCashCents,
      cashVarianceCents,
      closedAt,
      closeNote: note,
    });
    await logAudit(ctx, staff, {
      action: "billing.shiftClosed",
      entityType: "cashierShift",
      entityId: shift._id,
      summary: `Closed shift with cash variance of ${cashVarianceCents} cents`,
      branchId: shift.branchId,
    });
    return { expectedCashCents, cashVarianceCents };
  },
});

export const shiftQueue = query({
  args: { branchId: v.optional(v.id("branches")) },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "billing.shifts.approve");
    const branchId = assertBranchSelection(staff, args.branchId);
    return await ctx.db
      .query("cashierShifts")
      .withIndex("by_branchId_and_status", (q) =>
        q.eq("branchId", branchId).eq("status", "pending_approval"),
      )
      .order("desc")
      .take(100);
  },
});

export const approveShift = mutation({
  args: {
    shiftId: v.id("cashierShifts"),
    decision: v.union(v.literal("approve"), v.literal("reject")),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "billing.shifts.approve");
    const shift = await ctx.db.get("cashierShifts", args.shiftId);
    if (!shift) fail("NOT_FOUND", "Cashier shift not found");
    branchScope(staff, shift.branchId);
    if (shift.status !== "pending_approval") {
      fail("CONFLICT", "This reconciliation is no longer awaiting approval");
    }
    if (shift.cashierEmployeeId === staff.employee._id) {
      fail("FORBIDDEN", "Cashiers cannot approve their own reconciliation");
    }
    const note = optionalText(args.note, "Approval note", 300);
    if (args.decision === "reject" && !note) {
      fail("BAD_REQUEST", "Add a reason when rejecting a reconciliation");
    }
    const status = args.decision === "approve" ? "approved" : "rejected";
    await ctx.db.patch("cashierShifts", shift._id, {
      status,
      approvedByName: staff.employee.fullName,
      approvedAt: new Date().toISOString(),
      approvalNote: note,
    });
    await logAudit(ctx, staff, {
      action: `billing.shift${args.decision === "approve" ? "Approved" : "Rejected"}`,
      entityType: "cashierShift",
      entityId: shift._id,
      summary: `${args.decision === "approve" ? "Approved" : "Rejected"} cash reconciliation for ${shift.cashierName}${note ? `: ${note}` : ""}`,
      branchId: shift.branchId,
    });
    return null;
  },
});

export const reopenRejectedShift = mutation({
  args: { shiftId: v.id("cashierShifts") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "billing.shifts");
    const shift = await ctx.db.get("cashierShifts", args.shiftId);
    if (!shift) fail("NOT_FOUND", "Cashier shift not found");
    if (
      shift.cashierEmployeeId !== staff.employee._id ||
      shift.status !== "rejected"
    ) {
      fail("FORBIDDEN", "Only the cashier can reopen their rejected shift");
    }
    await ctx.db.patch("cashierShifts", shift._id, {
      status: "open",
      expectedCashCents: undefined,
      countedCashCents: undefined,
      cashVarianceCents: undefined,
      closedAt: undefined,
      closeNote: undefined,
      approvedByName: undefined,
      approvedAt: undefined,
      approvalNote: undefined,
    });
    return null;
  },
});

export const createInvoice = mutation({
  args: {
    branchId: v.id("branches"),
    division: billingDivision,
    customerId: v.optional(v.id("customers")),
    customerName: v.string(),
    customerPhone: v.optional(v.string()),
    items: v.array(
      v.object({
        catalogItemId: v.id("billingCatalog"),
        quantity: v.number(),
        discountCents: v.number(),
      }),
    ),
    payments: v.array(
      v.object({
        amountCents: v.number(),
        method: billingPaymentMethod,
        reference: v.optional(v.string()),
      }),
    ),
    gatewayPayment: v.optional(
      v.object({
        amountCents: v.number(),
        email: v.string(),
      }),
    ),
    dueDate: v.optional(v.string()),
    creditReason: v.optional(v.string()),
    discountReason: v.optional(v.string()),
    notes: v.optional(v.string()),
    saveAsDraft: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "pos.checkout");
    await assertBranch(ctx, staff, args.branchId);
    if (args.items.length === 0 || args.items.length > 50) {
      fail("BAD_REQUEST", "Add between one and fifty items");
    }
    if (args.payments.length > 10) {
      fail("BAD_REQUEST", "An invoice can have at most ten tender entries");
    }
    if (args.payments.some((payment) => payment.method === "paystack")) {
      fail(
        "BAD_REQUEST",
        "Choose Paystack checkout instead of entering it as a manual payment",
      );
    }
    if (
      args.saveAsDraft &&
      (args.payments.length > 0 || args.gatewayPayment !== undefined)
    ) {
      fail("BAD_REQUEST", "Draft invoices cannot include payments");
    }
    const shift =
      args.payments.length > 0 || args.gatewayPayment
        ? await requireOpenShift(ctx, staff, args.branchId)
        : null;
    const settings = await settingsFor(ctx, staff.employee.workspaceId);
    let customerName = requireText(args.customerName, "Customer name", 100);
    let customerPhone = optionalText(args.customerPhone, "Customer phone", 30);
    if (args.customerId) {
      const customer = await ctx.db.get("customers", args.customerId);
      if (
        !customer ||
        customer.status === "blocked" ||
        (staff.employee.workspaceId &&
          customer.workspaceId !== staff.employee.workspaceId)
      ) {
        fail("BAD_REQUEST", "Select an active customer");
      }
      if (
        customer.branchId !== args.branchId &&
        !staff.permissions.includes("branches.all")
      ) {
        fail("FORBIDDEN", "This customer belongs to another branch");
      }
      customerName = customer.fullName;
      customerPhone = customer.phone;
    }
    const lines: Array<{
      catalogItemId: Id<"billingCatalog">;
      name: string;
      kind: "service" | "package" | "product";
      quantity: number;
      unitPriceCents: number;
      discountCents: number;
      taxable: boolean;
      taxCents: number;
      lineTotalCents: number;
    }> = [];
    for (const requested of args.items) {
      if (
        !Number.isInteger(requested.quantity) ||
        requested.quantity < 1 ||
        requested.quantity > 1000
      ) {
        fail(
          "BAD_REQUEST",
          "Item quantity must be a whole number between 1 and 1,000",
        );
      }
      const item = await ctx.db.get("billingCatalog", requested.catalogItemId);
      if (!item || !item.active || item.branchId !== args.branchId) {
        fail("BAD_REQUEST", "One of the selected items is no longer available");
      }
      if (item.division !== "general" && item.division !== args.division) {
        fail("BAD_REQUEST", `${item.name} is not available in this division`);
      }
      const gross = item.priceCents * requested.quantity;
      if (!Number.isSafeInteger(gross)) {
        fail("BAD_REQUEST", `${item.name}'s line amount is too large`);
      }
      if (
        !Number.isSafeInteger(requested.discountCents) ||
        requested.discountCents < 0 ||
        requested.discountCents > gross
      ) {
        fail(
          "BAD_REQUEST",
          `Discount cannot exceed ${item.name}'s line amount`,
        );
      }
      if (
        requested.discountCents > 0 &&
        !staff.permissions.includes("billing.discount")
      ) {
        fail("FORBIDDEN", "Your role cannot apply invoice discounts");
      }
      const taxableAmount = item.taxable ? gross - requested.discountCents : 0;
      const taxCents = Math.round(
        (taxableAmount * settings.taxRateBps) / 10000,
      );
      lines.push({
        catalogItemId: item._id,
        name: item.name,
        kind: item.kind,
        quantity: requested.quantity,
        unitPriceCents: item.priceCents,
        discountCents: requested.discountCents,
        taxable: item.taxable,
        taxCents,
        lineTotalCents: gross - requested.discountCents + taxCents,
      });
    }
    const subtotalCents = lines.reduce(
      (sum, line) => sum + line.quantity * line.unitPriceCents,
      0,
    );
    const discountCents = lines.reduce(
      (sum, line) => sum + line.discountCents,
      0,
    );
    const taxCents = lines.reduce((sum, line) => sum + line.taxCents, 0);
    const discountReason = optionalText(
      args.discountReason,
      "Discount reason",
      300,
    );
    if (discountCents > 0) {
      if (!staff.permissions.includes("billing.discount")) {
        fail("FORBIDDEN", "Your role cannot apply invoice discounts");
      }
      if (!discountReason) {
        fail("BAD_REQUEST", "Add a reason for the invoice discount");
      }
    }
    const totalCents = subtotalCents - discountCents + taxCents;
    if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
      fail("BAD_REQUEST", "Invoice total must be above zero");
    }
    const paidCents = args.payments.reduce(
      (sum, item) => sum + item.amountCents,
      0,
    );
    if (paidCents > totalCents)
      fail("BAD_REQUEST", "Payments exceed the invoice total");
    const gatewayAmountCents = args.gatewayPayment?.amountCents ?? 0;
    if (args.gatewayPayment) {
      if (
        !Number.isSafeInteger(gatewayAmountCents) ||
        gatewayAmountCents <= 0 ||
        gatewayAmountCents > totalCents - paidCents
      ) {
        fail(
          "BAD_REQUEST",
          "Paystack amount must fit within the invoice total",
        );
      }
      if (!settings.enabledPaymentMethods.includes("paystack")) {
        fail("BAD_REQUEST", "Paystack is disabled in billing settings");
      }
      requireEmail(args.gatewayPayment.email);
    }
    const outstandingCents = totalCents - paidCents - gatewayAmountCents;
    const creditReason = optionalText(args.creditReason, "Credit reason", 300);
    if (args.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(args.dueDate)) {
      fail("BAD_REQUEST", "Due date must use YYYY-MM-DD format");
    }
    if (!args.saveAsDraft && outstandingCents > 0 && !creditReason) {
      fail(
        "FORBIDDEN",
        "Explain the remaining balance to authorise invoice credit",
      );
    }
    if (
      !args.saveAsDraft &&
      outstandingCents > 0 &&
      !staff.permissions.includes("billing.credit")
    ) {
      fail("FORBIDDEN", "Your role cannot authorise an unpaid invoice balance");
    }
    const number = await nextBillingNumber(
      ctx,
      "invoice",
      settings.invoicePrefix,
      staff.employee.workspaceId,
    );
    const createdAt = new Date().toISOString();
    const invoiceId = await ctx.db.insert("billingInvoices", {
      number,
      branchId: args.branchId,
      division: args.division,
      customerId: args.customerId,
      customerName,
      customerPhone,
      items: lines,
      subtotalCents,
      discountCents,
      discountReason,
      taxName: settings.taxName,
      taxRateBps: settings.taxRateBps,
      taxCents,
      totalCents,
      paidCents: 0,
      refundedCents: 0,
      creditedCents: 0,
      status: args.saveAsDraft ? "draft" : "issued",
      dueDate: args.dueDate,
      creditReason,
      notes: optionalText(args.notes, "Invoice notes", 500),
      createdByEmployeeId: staff.employee._id,
      createdByName: staff.employee.fullName,
      createdAt,
    });
    const invoice = await ctx.db.get("billingInvoices", invoiceId);
    if (!invoice)
      throw new Error("Created billing invoice could not be reloaded");
    if (!args.saveAsDraft) {
      await consumeInvoiceProducts(ctx, staff, args.branchId, invoiceId, lines);
    }
    let currentInvoice = invoice;
    for (const payment of args.payments) {
      if (!shift) throw new Error("Checkout payment had no cashier shift");
      await recordPayment(ctx, staff, currentInvoice, shift._id, payment);
      const updatedInvoice = await ctx.db.get("billingInvoices", invoiceId);
      if (!updatedInvoice)
        throw new Error("Billing invoice disappeared during checkout");
      currentInvoice = updatedInvoice;
    }
    if (args.gatewayPayment) {
      if (!shift) throw new Error("Paystack checkout had no cashier shift");
      await createPaystackRequest(
        ctx,
        staff,
        currentInvoice,
        shift,
        gatewayAmountCents,
        args.gatewayPayment.email,
      );
    }
    await logAudit(ctx, staff, {
      action: "billing.invoiceCreated",
      entityType: "billingInvoice",
      entityId: invoiceId,
      summary: `Created ${number} for ${customerName} (${totalCents} cents)`,
      branchId: args.branchId,
    });
    return invoiceId;
  },
});

export const issueDraft = mutation({
  args: {
    invoiceId: v.id("billingInvoices"),
    creditReason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "pos.checkout");
    const invoice = await invoiceForStaff(ctx, staff, args.invoiceId);
    if (invoice.status !== "draft") {
      fail("CONFLICT", "Only draft invoices can be issued");
    }
    const creditReason = optionalText(args.creditReason, "Credit reason", 300);
    if (
      balanceOf(invoice) > 0 &&
      !staff.permissions.includes("billing.credit")
    ) {
      fail(
        "FORBIDDEN",
        "Your role cannot issue an invoice with an unpaid balance",
      );
    }
    if (balanceOf(invoice) > 0 && !creditReason) {
      fail("BAD_REQUEST", "Add a reason for the remaining invoice balance");
    }
    await consumeInvoiceProducts(
      ctx,
      staff,
      invoice.branchId,
      invoice._id,
      invoice.items,
    );
    await ctx.db.patch("billingInvoices", invoice._id, {
      status:
        invoice.paidCents >= invoice.totalCents - invoice.creditedCents
          ? "paid"
          : invoice.paidCents > 0
            ? "partial"
            : "issued",
      creditReason,
    });
    await logAudit(ctx, staff, {
      action: "billing.invoiceIssued",
      entityType: "billingInvoice",
      entityId: invoice._id,
      summary: `Issued draft invoice ${invoice.number}`,
      branchId: invoice.branchId,
    });
    return null;
  },
});

export const listInvoices = query({
  args: {
    branchId: v.optional(v.id("branches")),
    status: v.optional(
      v.union(
        v.literal("draft"),
        v.literal("issued"),
        v.literal("partial"),
        v.literal("paid"),
        v.literal("cancelled"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const staff = await requirePosStaff(ctx);
    const branchId = assertBranchSelection(staff, args.branchId);
    const records = args.status
      ? await ctx.db
          .query("billingInvoices")
          .withIndex("by_branchId_and_status", (q) =>
            q.eq("branchId", branchId).eq("status", args.status!),
          )
          .order("desc")
          .take(100)
      : await ctx.db
          .query("billingInvoices")
          .withIndex("by_branchId_and_createdAt", (q) =>
            q.eq("branchId", branchId),
          )
          .order("desc")
          .take(100);
    return records;
  },
});

export const getInvoice = query({
  args: { invoiceId: v.id("billingInvoices") },
  handler: async (ctx, args) => {
    const staff = await requirePosStaff(ctx);
    const invoice = await invoiceForStaff(ctx, staff, args.invoiceId);
    const payments = await ctx.db
      .query("billingPayments")
      .withIndex("by_invoiceId", (q) => q.eq("invoiceId", invoice._id))
      .order("asc")
      .take(100);
    const creditNotes = await ctx.db
      .query("billingCreditNotes")
      .withIndex("by_invoiceId", (q) => q.eq("invoiceId", invoice._id))
      .order("asc")
      .take(100);
    const refunds = await ctx.db
      .query("billingRefunds")
      .withIndex("by_invoiceId", (q) => q.eq("invoiceId", invoice._id))
      .order("asc")
      .take(100);
    return {
      ...invoice,
      payments,
      creditNotes,
      refunds,
      balanceCents: balanceOf(invoice),
    };
  },
});

export const latestStkRequest = query({
  args: { invoiceId: v.id("billingInvoices") },
  handler: async (ctx, args) => {
    const staff = await requirePosStaff(ctx);
    const invoice = await invoiceForStaff(ctx, staff, args.invoiceId);
    return await ctx.db
      .query("mpesaStkRequests")
      .withIndex("by_invoiceId", (q) => q.eq("invoiceId", invoice._id))
      .order("desc")
      .first();
  },
});

export const latestPaystackRequest = query({
  args: { invoiceId: v.id("billingInvoices") },
  handler: async (ctx, args) => {
    const staff = await requirePosStaff(ctx);
    const invoice = await invoiceForStaff(ctx, staff, args.invoiceId);
    return await ctx.db
      .query("paystackRequests")
      .withIndex("by_invoiceId", (q) => q.eq("invoiceId", invoice._id))
      .order("desc")
      .first();
  },
});

export const startPaystackCheckout = mutation({
  args: {
    invoiceId: v.id("billingInvoices"),
    amountCents: v.number(),
    email: v.string(),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "pos.checkout");
    const invoice = await invoiceForStaff(ctx, staff, args.invoiceId);
    if (invoice.status === "draft" || invoice.status === "cancelled") {
      fail(
        "BAD_REQUEST",
        "Issue an active invoice before paying with Paystack",
      );
    }
    if (
      !Number.isSafeInteger(args.amountCents) ||
      args.amountCents <= 0 ||
      args.amountCents > balanceOf(invoice)
    ) {
      fail(
        "BAD_REQUEST",
        "Paystack amount must fit within the invoice balance",
      );
    }
    const settings = await settingsFor(ctx, staff.employee.workspaceId);
    if (!settings.enabledPaymentMethods.includes("paystack")) {
      fail("BAD_REQUEST", "Paystack is disabled in billing settings");
    }
    const pendingGateway = await pendingInvoiceGateway(ctx, invoice._id);
    if (pendingGateway) {
      fail("CONFLICT", `Wait for the pending ${pendingGateway} payment first`);
    }
    const shift = await requireOpenShift(ctx, staff, invoice.branchId);
    await createPaystackRequest(
      ctx,
      staff,
      invoice,
      shift,
      args.amountCents,
      args.email,
    );
    return null;
  },
});

export const paystackInitializationDetails = internalQuery({
  args: { requestId: v.id("paystackRequests") },
  handler: async (ctx, args) => {
    const request = await ctx.db.get("paystackRequests", args.requestId);
    if (!request) return null;
    const invoice = await ctx.db.get("billingInvoices", request.invoiceId);
    if (!invoice) return null;
    return {
      ...request,
      invoiceNumber: invoice.number,
    };
  },
});

export const paystackVerificationDetails = internalQuery({
  args: { reference: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("paystackRequests")
      .withIndex("by_reference", (q) => q.eq("reference", args.reference))
      .unique();
  },
});

export const paystackReturnRequest = query({
  args: { reference: v.string() },
  handler: async (ctx, args) => {
    if (args.reference.length > 100) return null;
    const staff = await requirePosStaff(ctx);
    const request = await ctx.db
      .query("paystackRequests")
      .withIndex("by_reference", (q) => q.eq("reference", args.reference))
      .unique();
    if (!request) return null;
    branchScope(staff, request.branchId);
    return {
      invoiceId: request.invoiceId,
      status: request.status,
      resultDescription: request.resultDescription,
    };
  },
});

export const recordInvoicePayment = mutation({
  args: {
    invoiceId: v.id("billingInvoices"),
    amountCents: v.number(),
    method: billingPaymentMethod,
    reference: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "pos.checkout");
    const invoice = await invoiceForStaff(ctx, staff, args.invoiceId);
    if (invoice.status === "draft") {
      fail("BAD_REQUEST", "Issue this draft before receiving payment");
    }
    if (invoice.status === "cancelled")
      fail("BAD_REQUEST", "Cancelled invoices cannot be paid");
    const pendingGateway = await pendingInvoiceGateway(ctx, invoice._id);
    if (pendingGateway) {
      fail(
        "CONFLICT",
        `Wait for the pending ${pendingGateway} payment before recording another tender`,
      );
    }
    const shift = await requireOpenShift(ctx, staff, invoice.branchId);
    await recordPayment(ctx, staff, invoice, shift._id, args);
    await logAudit(ctx, staff, {
      action: "billing.paymentReceived",
      entityType: "billingPayment",
      entityId: invoice._id,
      summary: `Received ${args.amountCents} cents for ${invoice.number}`,
      branchId: invoice.branchId,
    });
    return null;
  },
});

export const refundPayment = mutation({
  args: {
    paymentId: v.id("billingPayments"),
    amountCents: v.number(),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "billing.refund");
    const payment = await ctx.db.get("billingPayments", args.paymentId);
    if (!payment) fail("NOT_FOUND", "Payment not found");
    const invoice = await invoiceForStaff(ctx, staff, payment.invoiceId);
    const pendingGateway = await pendingInvoiceGateway(ctx, invoice._id);
    if (pendingGateway) {
      fail("CONFLICT", `Wait for the pending ${pendingGateway} payment first`);
    }
    const shift = await requireOpenShift(ctx, staff, invoice.branchId);
    const reason = requireText(args.reason, "Refund reason", 300);
    const availableCents = payment.amountCents - payment.refundedCents;
    if (
      !Number.isSafeInteger(args.amountCents) ||
      args.amountCents <= 0 ||
      args.amountCents > availableCents
    ) {
      fail(
        "BAD_REQUEST",
        "Refund must be positive and no more than the payment's unrefunded amount",
      );
    }
    const refundedAt = new Date().toISOString();
    await ctx.db.insert("billingRefunds", {
      paymentId: payment._id,
      invoiceId: invoice._id,
      shiftId: shift._id,
      amountCents: args.amountCents,
      reason,
      refundedByEmployeeId: staff.employee._id,
      refundedByName: staff.employee.fullName,
      refundedAt,
    });
    await ctx.db.patch("billingPayments", payment._id, {
      refundedCents: payment.refundedCents + args.amountCents,
    });
    await ctx.db.patch("billingInvoices", invoice._id, {
      refundedCents: invoice.refundedCents + args.amountCents,
      status: paymentStatus(
        invoice.totalCents,
        invoice.creditedCents,
        invoice.paidCents,
        invoice.refundedCents + args.amountCents,
      ),
    });
    await ctx.db.patch("cashierShifts", shift._id, {
      cashRefundedCents:
        shift.cashRefundedCents +
        (payment.method === "cash" ? args.amountCents : 0),
      nonCashRefundedCents:
        shift.nonCashRefundedCents +
        (payment.method === "cash" ? 0 : args.amountCents),
    });
    await logAudit(ctx, staff, {
      action: "billing.paymentRefunded",
      entityType: "billingPayment",
      entityId: payment._id,
      summary: `Refunded ${args.amountCents} cents from ${invoice.number}: ${reason}`,
      branchId: invoice.branchId,
    });
    return null;
  },
});

export const issueCreditNote = mutation({
  args: {
    invoiceId: v.id("billingInvoices"),
    amountCents: v.number(),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "billing.refund");
    const invoice = await invoiceForStaff(ctx, staff, args.invoiceId);
    if (invoice.status === "draft") {
      fail("BAD_REQUEST", "Issue this draft before creating a credit note");
    }
    const pendingGateway = await pendingInvoiceGateway(ctx, invoice._id);
    if (pendingGateway) {
      fail(
        "CONFLICT",
        `Wait for the pending ${pendingGateway} payment before issuing a credit note`,
      );
    }
    if (invoice.status === "cancelled")
      fail("BAD_REQUEST", "Cancelled invoices cannot be credited");
    const amountAvailable =
      invoice.totalCents -
      invoice.creditedCents -
      invoice.paidCents +
      invoice.refundedCents;
    if (
      !Number.isSafeInteger(args.amountCents) ||
      args.amountCents <= 0 ||
      args.amountCents > amountAvailable
    ) {
      fail(
        "BAD_REQUEST",
        "Credit note must be positive and no more than the outstanding amount",
      );
    }
    const reason = requireText(args.reason, "Credit note reason", 300);
    const settings = await settingsFor(ctx, staff.employee.workspaceId);
    const number = await nextBillingNumber(
      ctx,
      "creditNote",
      `CN-${settings.invoicePrefix}`,
      staff.employee.workspaceId,
    );
    const createdAt = new Date().toISOString();
    const noteId = await ctx.db.insert("billingCreditNotes", {
      number,
      invoiceId: invoice._id,
      branchId: invoice.branchId,
      amountCents: args.amountCents,
      reason,
      createdByEmployeeId: staff.employee._id,
      createdByName: staff.employee.fullName,
      createdAt,
    });
    const creditedCents = invoice.creditedCents + args.amountCents;
    await ctx.db.patch("billingInvoices", invoice._id, {
      creditedCents,
      status: paymentStatus(
        invoice.totalCents,
        creditedCents,
        invoice.paidCents,
        invoice.refundedCents,
      ),
    });
    await logAudit(ctx, staff, {
      action: "billing.creditNoteIssued",
      entityType: "billingInvoice",
      entityId: invoice._id,
      summary: `Issued credit note ${number} for ${args.amountCents} cents: ${reason}`,
      branchId: invoice.branchId,
    });
    return noteId;
  },
});

export const cancelInvoice = mutation({
  args: { invoiceId: v.id("billingInvoices"), reason: v.string() },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "billing.refund");
    const invoice = await invoiceForStaff(ctx, staff, args.invoiceId);
    if (invoice.status === "cancelled")
      fail("CONFLICT", "Invoice is already cancelled");
    const pendingGateway = await pendingInvoiceGateway(ctx, invoice._id);
    if (pendingGateway) {
      fail(
        "CONFLICT",
        `Wait for the pending ${pendingGateway} payment before cancelling the invoice`,
      );
    }
    if (
      invoice.paidCents !== 0 ||
      invoice.refundedCents !== 0 ||
      invoice.creditedCents !== 0
    ) {
      fail(
        "BAD_REQUEST",
        "Invoices with payments or credit notes cannot be cancelled",
      );
    }
    const reason = requireText(args.reason, "Cancellation reason", 300);
    await ctx.db.patch("billingInvoices", invoice._id, { status: "cancelled" });
    await logAudit(ctx, staff, {
      action: "billing.invoiceCancelled",
      entityType: "billingInvoice",
      entityId: invoice._id,
      summary: `Cancelled ${invoice.number}: ${reason}`,
      branchId: invoice.branchId,
    });
    return null;
  },
});

export const recordStkRequest = internalMutation({
  args: {
    invoiceId: v.id("billingInvoices"),
    shiftId: v.id("cashierShifts"),
    phone: v.string(),
    amountCents: v.number(),
    merchantRequestId: v.string(),
    checkoutRequestId: v.string(),
    employeeId: v.id("employees"),
  },
  handler: async (ctx, args) => {
    const invoice = await ctx.db.get("billingInvoices", args.invoiceId);
    const shift = await ctx.db.get("cashierShifts", args.shiftId);
    if (
      !invoice ||
      !shift ||
      shift.status !== "open" ||
      shift.branchId !== invoice.branchId
    ) {
      fail("CONFLICT", "Invoice or cashier shift is no longer available");
    }
    if (args.amountCents <= 0 || args.amountCents > balanceOf(invoice)) {
      fail("BAD_REQUEST", "STK amount must be within the invoice balance");
    }
    return await ctx.db.insert("mpesaStkRequests", {
      invoiceId: invoice._id,
      shiftId: shift._id,
      branchId: invoice.branchId,
      amountCents: args.amountCents,
      phone: args.phone,
      merchantRequestId: args.merchantRequestId,
      checkoutRequestId: args.checkoutRequestId,
      status: "pending",
      createdByEmployeeId: args.employeeId,
      createdAt: new Date().toISOString(),
    });
  },
});

export const pendingStkRequest = internalQuery({
  args: { checkoutRequestId: v.string() },
  handler: async (ctx, args) => {
    const request = await ctx.db
      .query("mpesaStkRequests")
      .withIndex("by_checkoutRequestId", (q) =>
        q.eq("checkoutRequestId", args.checkoutRequestId),
      )
      .unique();
    return request;
  },
});

export const completeStkRequest = internalMutation({
  args: {
    checkoutRequestId: v.string(),
    resultCode: v.number(),
    resultDescription: v.string(),
    receipt: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const request = await ctx.db
      .query("mpesaStkRequests")
      .withIndex("by_checkoutRequestId", (q) =>
        q.eq("checkoutRequestId", args.checkoutRequestId),
      )
      .unique();
    if (!request || request.status !== "pending") return null;
    const completedAt = new Date().toISOString();
    if (args.resultCode !== 0 || !args.receipt) {
      await ctx.db.patch("mpesaStkRequests", request._id, {
        status: "failed",
        resultCode: args.resultCode,
        resultDescription: args.resultDescription.slice(0, 300),
        completedAt,
      });
      return null;
    }
    const invoice = await ctx.db.get("billingInvoices", request.invoiceId);
    const shift = await ctx.db.get("cashierShifts", request.shiftId);
    if (
      !invoice ||
      invoice.status === "cancelled" ||
      request.amountCents > balanceOf(invoice) ||
      !shift ||
      shift.status !== "open"
    ) {
      await ctx.db.patch("mpesaStkRequests", request._id, {
        status: "failed",
        resultCode: -1,
        resultDescription:
          "Invoice or cashier shift closed before payment confirmation",
        completedAt,
      });
      return null;
    }
    const reference = args.receipt.toUpperCase().replace(/\s/g, "");
    const referenceKey = `mpesa:${reference}`;
    const duplicate = await ctx.db
      .query("billingPayments")
      .withIndex("by_referenceKey", (q) => q.eq("referenceKey", referenceKey))
      .first();
    const washDuplicate = await ctx.db
      .query("payments")
      .withIndex("by_referenceKey", (q) => q.eq("referenceKey", referenceKey))
      .first();
    if (duplicate || washDuplicate?.status === "posted") {
      await ctx.db.patch("mpesaStkRequests", request._id, {
        status: "failed",
        resultCode: -2,
        resultDescription: "M-Pesa receipt already recorded",
        completedAt,
      });
      return null;
    }
    const originalStaff = await ctx.db.get(
      "employees",
      request.createdByEmployeeId,
    );
    const receivedByName = originalStaff?.fullName ?? shift.cashierName;
    await ctx.db.insert("billingPayments", {
      invoiceId: invoice._id,
      branchId: invoice.branchId,
      shiftId: shift._id,
      amountCents: request.amountCents,
      method: "mpesa",
      reference,
      referenceKey,
      receivedByEmployeeId: request.createdByEmployeeId,
      receivedByName,
      receivedAt: completedAt,
      status: "posted",
      refundedCents: 0,
    });
    const paidCents = invoice.paidCents + request.amountCents;
    await ctx.db.patch("billingInvoices", invoice._id, {
      paidCents,
      status: paymentStatus(
        invoice.totalCents,
        invoice.creditedCents,
        paidCents,
        invoice.refundedCents,
      ),
    });
    await ctx.db.patch("cashierShifts", shift._id, {
      nonCashReceivedCents: shift.nonCashReceivedCents + request.amountCents,
    });
    await ctx.db.patch("mpesaStkRequests", request._id, {
      status: "succeeded",
      resultCode: 0,
      resultDescription: args.resultDescription.slice(0, 300),
      mpesaReceipt: reference,
      completedAt,
    });
    return null;
  },
});

export const openShiftForAction = query({
  args: { branchId: v.id("branches") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "pos.checkout");
    branchScope(staff, args.branchId);
    return await ctx.db
      .query("cashierShifts")
      .withIndex("by_cashierEmployeeId_and_status", (q) =>
        q.eq("cashierEmployeeId", staff.employee._id).eq("status", "open"),
      )
      .first();
  },
});

export const updateStkInitiationFailure = internalMutation({
  args: { checkoutRequestId: v.string(), message: v.string() },
  handler: async (ctx, args) => {
    const request = await ctx.db
      .query("mpesaStkRequests")
      .withIndex("by_checkoutRequestId", (q) =>
        q.eq("checkoutRequestId", args.checkoutRequestId),
      )
      .unique();
    if (!request || request.status !== "pending") return null;
    await ctx.db.patch("mpesaStkRequests", request._id, {
      status: "failed",
      resultDescription: args.message.slice(0, 300),
      completedAt: new Date().toISOString(),
    });
    return null;
  },
});

export const setPaystackAuthorizationUrl = internalMutation({
  args: {
    requestId: v.id("paystackRequests"),
    authorizationUrl: v.string(),
  },
  handler: async (ctx, args) => {
    const request = await ctx.db.get("paystackRequests", args.requestId);
    if (!request || request.status !== "pending") return null;
    await ctx.db.patch("paystackRequests", request._id, {
      authorizationUrl: args.authorizationUrl,
    });
    return null;
  },
});

export const failPaystackInitialization = internalMutation({
  args: { requestId: v.id("paystackRequests"), message: v.string() },
  handler: async (ctx, args) => {
    const request = await ctx.db.get("paystackRequests", args.requestId);
    if (!request || request.status !== "pending") return null;
    await ctx.db.patch("paystackRequests", request._id, {
      status: "failed",
      resultDescription: args.message.slice(0, 300),
      completedAt: new Date().toISOString(),
    });
    return null;
  },
});

export const completePaystackPayment = internalMutation({
  args: {
    reference: v.string(),
    returnedReference: v.optional(v.string()),
    status: v.union(v.literal("success"), v.literal("failed")),
    amountCents: v.optional(v.number()),
    currency: v.optional(v.string()),
    transactionId: v.optional(v.string()),
    channel: v.optional(v.string()),
    message: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const request = await ctx.db
      .query("paystackRequests")
      .withIndex("by_reference", (q) => q.eq("reference", args.reference))
      .unique();
    if (!request) return { status: "missing" as const };
    if (request.status !== "pending") {
      return { status: request.status, invoiceId: request.invoiceId };
    }

    const completedAt = new Date().toISOString();
    if (args.status === "failed") {
      await ctx.db.patch("paystackRequests", request._id, {
        status: "failed",
        resultDescription:
          args.message?.slice(0, 300) ?? "Paystack did not confirm payment",
        completedAt,
      });
      return { status: "failed" as const, invoiceId: request.invoiceId };
    }

    if (
      args.returnedReference !== request.reference ||
      args.amountCents !== request.amountCents ||
      args.currency?.toUpperCase() !== request.currency
    ) {
      await ctx.db.patch("paystackRequests", request._id, {
        status: "review",
        resultDescription:
          "Paystack reported a successful transaction with a mismatched amount or currency. Reconcile this payment before closing the shift.",
        transactionId: args.transactionId,
        channel: args.channel,
        completedAt,
      });
      return { status: "review" as const, invoiceId: request.invoiceId };
    }

    const invoice = await ctx.db.get("billingInvoices", request.invoiceId);
    const shift = await ctx.db.get("cashierShifts", request.shiftId);
    if (
      !invoice ||
      invoice.status === "draft" ||
      invoice.status === "cancelled" ||
      request.amountCents > balanceOf(invoice) ||
      !shift ||
      shift.status !== "open"
    ) {
      await ctx.db.patch("paystackRequests", request._id, {
        status: "review",
        resultDescription:
          "Paystack confirmed payment, but the invoice or cashier shift needs manual reconciliation.",
        transactionId: args.transactionId,
        channel: args.channel,
        completedAt,
      });
      return { status: "review" as const, invoiceId: request.invoiceId };
    }

    const referenceKey = `paystack:${request.reference}`;
    const duplicate = await ctx.db
      .query("billingPayments")
      .withIndex("by_referenceKey", (q) => q.eq("referenceKey", referenceKey))
      .first();
    if (duplicate) {
      await ctx.db.patch("paystackRequests", request._id, {
        status: "review",
        resultDescription:
          "This Paystack reference is already recorded on another payment.",
        transactionId: args.transactionId,
        channel: args.channel,
        completedAt,
      });
      return { status: "review" as const, invoiceId: request.invoiceId };
    }

    const employee = await ctx.db.get("employees", request.createdByEmployeeId);
    await ctx.db.insert("billingPayments", {
      invoiceId: invoice._id,
      branchId: invoice.branchId,
      shiftId: shift._id,
      amountCents: request.amountCents,
      method: "paystack",
      reference: request.reference,
      referenceKey,
      receivedByEmployeeId: request.createdByEmployeeId,
      receivedByName: employee?.fullName ?? shift.cashierName,
      receivedAt: completedAt,
      status: "posted",
      refundedCents: 0,
    });
    const paidCents = invoice.paidCents + request.amountCents;
    await ctx.db.patch("billingInvoices", invoice._id, {
      paidCents,
      status: paymentStatus(
        invoice.totalCents,
        invoice.creditedCents,
        paidCents,
        invoice.refundedCents,
      ),
    });
    await ctx.db.patch("cashierShifts", shift._id, {
      nonCashReceivedCents: shift.nonCashReceivedCents + request.amountCents,
    });
    await ctx.db.patch("paystackRequests", request._id, {
      status: "succeeded",
      resultDescription: "Payment verified through Paystack",
      transactionId: args.transactionId,
      channel: args.channel,
      completedAt,
    });
    return { status: "succeeded" as const, invoiceId: invoice._id };
  },
});
