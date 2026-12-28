import { v, type Infer } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { branchScope, requirePermission, type Staff } from "./lib/access";
import { logAudit } from "./lib/audit";
import { bumpCounter } from "./lib/counters";
import { fail, optionalText, requireText } from "./lib/errors";
import { financePaymentMethod } from "./schema/finance";
import {
  businessDay,
  businessTimeRangeBounds,
  isDay,
  rangeLength,
} from "./shared/time";

const ledgerSource = v.union(
  v.object({
    kind: v.literal("wash_payment"),
    paymentId: v.id("payments"),
  }),
  v.object({
    kind: v.literal("wash_reversal"),
    paymentId: v.id("payments"),
  }),
  v.object({
    kind: v.literal("pos_payment"),
    paymentId: v.id("billingPayments"),
  }),
  v.object({
    kind: v.literal("pos_refund"),
    refundId: v.id("billingRefunds"),
  }),
  v.object({
    kind: v.literal("carpet_payment"),
    paymentId: v.id("carpetPayments"),
  }),
  v.object({
    kind: v.literal("bill_payment"),
    paymentId: v.id("financeBillPayments"),
  }),
);
type LedgerSource = Infer<typeof ledgerSource>;
type LedgerDirection = "inflow" | "outflow";
type LedgerFlowType = "revenue" | "refund" | "expense";

type LedgerEntry = {
  key: string;
  sourceKey: string;
  source: LedgerSource;
  at: string;
  direction: LedgerDirection;
  flowType: LedgerFlowType;
  amountCents: number;
  category: string;
  method: string;
  description: string;
  employeeName: string;
};

function sourceKey(source: LedgerSource) {
  switch (source.kind) {
    case "wash_payment":
    case "wash_reversal":
    case "pos_payment":
    case "carpet_payment":
    case "bill_payment":
      return `${source.kind}:${source.paymentId}`;
    case "pos_refund":
      return `${source.kind}:${source.refundId}`;
  }
}

function amount(value: number, label: string) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    fail("BAD_REQUEST", `${label} must be a positive amount`);
  }
  return value;
}

function optionalReference(method: string, value: string | undefined) {
  const reference = optionalText(value, "Payment reference", 80);
  if (method !== "cash" && !reference) {
    fail("BAD_REQUEST", "Enter the payment reference");
  }
  return reference?.toUpperCase().replace(/\s/g, "");
}

async function assertUniquePaymentReference(
  ctx: MutationCtx,
  referenceKey: string | undefined,
) {
  if (!referenceKey) return;
  const [billPayment, carpetPayment, washPayment, posPayment] =
    await Promise.all([
      ctx.db
        .query("financeBillPayments")
        .withIndex("by_referenceKey", (q) => q.eq("referenceKey", referenceKey))
        .first(),
      ctx.db
        .query("carpetPayments")
        .withIndex("by_referenceKey", (q) => q.eq("referenceKey", referenceKey))
        .first(),
      ctx.db
        .query("payments")
        .withIndex("by_referenceKey", (q) => q.eq("referenceKey", referenceKey))
        .first(),
      ctx.db
        .query("billingPayments")
        .withIndex("by_referenceKey", (q) => q.eq("referenceKey", referenceKey))
        .first(),
    ]);
  if (billPayment || carpetPayment || washPayment || posPayment) {
    fail("CONFLICT", "This payment reference is already recorded");
  }
}

function dateBounds(from: string, to: string) {
  if (!isDay(from) || !isDay(to) || from > to) {
    fail("BAD_REQUEST", "Choose a valid date range");
  }
  if (rangeLength(from, to) > 366) {
    fail("BAD_REQUEST", "Choose a range of one year or less");
  }
  return businessTimeRangeBounds(from, to);
}

function entry(
  source: LedgerSource,
  at: string,
  direction: LedgerDirection,
  flowType: LedgerFlowType,
  amountCents: number,
  category: string,
  method: string,
  description: string,
  employeeName: string,
): LedgerEntry {
  const key = sourceKey(source);
  return {
    key,
    sourceKey: key,
    source,
    at,
    direction,
    flowType,
    amountCents,
    category,
    method,
    description,
    employeeName,
  };
}

async function ledgerForRange(
  ctx: QueryCtx,
  branchId: Id<"branches">,
  from: string,
  to: string,
) {
  const bounds = dateBounds(from, to);
  const [
    washPayments,
    washReversals,
    posPayments,
    posRefunds,
    carpetPayments,
    billPayments,
  ] = await Promise.all([
    ctx.db
      .query("payments")
      .withIndex("by_branchId_and_receivedAt", (q) =>
        q
          .eq("branchId", branchId)
          .gte("receivedAt", bounds.from)
          .lte("receivedAt", bounds.to),
      )
      .order("desc")
      .take(1001),
    ctx.db
      .query("payments")
      .withIndex("by_branchId_and_reversedAt", (q) =>
        q
          .eq("branchId", branchId)
          .gte("reversedAt", bounds.from)
          .lte("reversedAt", bounds.to),
      )
      .order("desc")
      .take(1001),
    ctx.db
      .query("billingPayments")
      .withIndex("by_branchId_and_receivedAt", (q) =>
        q
          .eq("branchId", branchId)
          .gte("receivedAt", bounds.from)
          .lte("receivedAt", bounds.to),
      )
      .order("desc")
      .take(1001),
    ctx.db
      .query("billingRefunds")
      .withIndex("by_refundedAt", (q) =>
        q.gte("refundedAt", bounds.from).lte("refundedAt", bounds.to),
      )
      .order("desc")
      .take(1001),
    ctx.db
      .query("carpetPayments")
      .withIndex("by_branchId_and_receivedAt", (q) =>
        q
          .eq("branchId", branchId)
          .gte("receivedAt", bounds.from)
          .lte("receivedAt", bounds.to),
      )
      .order("desc")
      .take(1001),
    ctx.db
      .query("financeBillPayments")
      .withIndex("by_branchId_and_paidAt", (q) =>
        q
          .eq("branchId", branchId)
          .gte("paidAt", bounds.from)
          .lte("paidAt", bounds.to),
      )
      .order("desc")
      .take(1001),
  ]);
  const refundRows = await Promise.all(
    posRefunds.map(async (refund) => ({
      refund,
      invoice: await ctx.db.get("billingInvoices", refund.invoiceId),
      payment: await ctx.db.get("billingPayments", refund.paymentId),
    })),
  );
  const posPaymentRows = await Promise.all(
    posPayments.map(async (payment) => {
      const invoice = await ctx.db.get("billingInvoices", payment.invoiceId);
      return entry(
        { kind: "pos_payment", paymentId: payment._id },
        payment.receivedAt,
        "inflow",
        "revenue",
        payment.amountCents,
        "POS sales",
        payment.method,
        `POS payment${invoice ? ` for invoice ${invoice.number}` : ""}`,
        payment.receivedByName,
      );
    }),
  );
  const carpetPaymentRows = await Promise.all(
    carpetPayments.map(async (payment) => {
      const order = await ctx.db.get("carpetOrders", payment.orderId);
      return entry(
        { kind: "carpet_payment", paymentId: payment._id },
        payment.receivedAt,
        "inflow",
        "revenue",
        payment.amountCents,
        "Carpet cleaning",
        payment.method,
        `Carpet order receipt${order ? ` ${order.number}` : ""}`,
        payment.receivedByName,
      );
    }),
  );
  const billPaymentRows = await Promise.all(
    billPayments.map(async (payment) => {
      const bill = await ctx.db.get("financeBills", payment.billId);
      return bill
        ? entry(
            { kind: "bill_payment", paymentId: payment._id },
            payment.paidAt,
            "outflow",
            "expense",
            payment.amountCents,
            bill.category,
            payment.method,
            `${bill.kind === "supplier_bill" ? "Supplier bill" : "Expense"} ${bill.number}: ${bill.description}`,
            payment.paidByName,
          )
        : null;
    }),
  );
  const entries: LedgerEntry[] = [
    ...washPayments.map((payment) =>
      entry(
        { kind: "wash_payment", paymentId: payment._id },
        payment.receivedAt,
        "inflow",
        "revenue",
        payment.amountCents,
        "Car wash",
        payment.method,
        `Car-wash receipt ${payment.number}`,
        payment.receivedByName,
      ),
    ),
    ...washReversals.flatMap((payment) =>
      payment.status === "reversed" && payment.reversedAt
        ? [
            entry(
              { kind: "wash_reversal", paymentId: payment._id },
              payment.reversedAt,
              "outflow",
              "refund",
              payment.amountCents,
              "Payment reversals",
              payment.method,
              `Reversal of car-wash receipt ${payment.number}: ${payment.reversedReason ?? ""}`,
              payment.reversedByName ?? "Staff",
            ),
          ]
        : [],
    ),
    ...posPaymentRows,
    ...refundRows.flatMap(({ refund, invoice, payment }) =>
      invoice?.branchId === branchId && payment
        ? [
            entry(
              { kind: "pos_refund", refundId: refund._id },
              refund.refundedAt,
              "outflow",
              "refund",
              refund.amountCents,
              "POS refunds",
              payment.method,
              `Refund for invoice ${invoice.number}: ${refund.reason}`,
              refund.refundedByName,
            ),
          ]
        : [],
    ),
    ...carpetPaymentRows,
    ...billPaymentRows.filter((item): item is LedgerEntry => item !== null),
  ].flat() as LedgerEntry[];
  const capped = entries
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 5000);
  return {
    entries: capped,
    truncated:
      washPayments.length > 1000 ||
      washReversals.length > 1000 ||
      posPayments.length > 1000 ||
      posRefunds.length > 1000 ||
      carpetPayments.length > 1000 ||
      billPayments.length > 1000 ||
      entries.length > 5000,
  };
}

async function resolveLedgerSource(
  ctx: QueryCtx,
  branchId: Id<"branches">,
  source: LedgerSource,
): Promise<Omit<LedgerEntry, "key" | "sourceKey" | "source">> {
  switch (source.kind) {
    case "wash_payment": {
      const payment = await ctx.db.get("payments", source.paymentId);
      if (!payment || payment.branchId !== branchId) {
        fail("NOT_FOUND", "Car-wash payment not found");
      }
      return {
        at: payment.receivedAt,
        direction: "inflow",
        flowType: "revenue",
        amountCents: payment.amountCents,
        category: "Car wash",
        method: payment.method,
        description: `Car-wash receipt ${payment.number}`,
        employeeName: payment.receivedByName,
      };
    }
    case "wash_reversal": {
      const payment = await ctx.db.get("payments", source.paymentId);
      if (
        !payment ||
        payment.branchId !== branchId ||
        payment.status !== "reversed" ||
        !payment.reversedAt
      ) {
        fail("NOT_FOUND", "Car-wash payment reversal not found");
      }
      return {
        at: payment.reversedAt,
        direction: "outflow",
        flowType: "refund",
        amountCents: payment.amountCents,
        category: "Payment reversals",
        method: payment.method,
        description: `Reversal of receipt ${payment.number}`,
        employeeName: payment.reversedByName ?? "Staff",
      };
    }
    case "pos_payment": {
      const payment = await ctx.db.get("billingPayments", source.paymentId);
      if (!payment || payment.branchId !== branchId) {
        fail("NOT_FOUND", "POS payment not found");
      }
      const invoice = await ctx.db.get("billingInvoices", payment.invoiceId);
      return {
        at: payment.receivedAt,
        direction: "inflow",
        flowType: "revenue",
        amountCents: payment.amountCents,
        category: "POS sales",
        method: payment.method,
        description: `POS payment${invoice ? ` for ${invoice.number}` : ""}`,
        employeeName: payment.receivedByName,
      };
    }
    case "pos_refund": {
      const refund = await ctx.db.get("billingRefunds", source.refundId);
      const invoice = refund
        ? await ctx.db.get("billingInvoices", refund.invoiceId)
        : null;
      const payment = refund
        ? await ctx.db.get("billingPayments", refund.paymentId)
        : null;
      if (!refund || invoice?.branchId !== branchId || !payment) {
        fail("NOT_FOUND", "POS refund not found");
      }
      return {
        at: refund.refundedAt,
        direction: "outflow",
        flowType: "refund",
        amountCents: refund.amountCents,
        category: "POS refunds",
        method: payment.method,
        description: `Refund for ${invoice.number}: ${refund.reason}`,
        employeeName: refund.refundedByName,
      };
    }
    case "carpet_payment": {
      const payment = await ctx.db.get("carpetPayments", source.paymentId);
      if (!payment || payment.branchId !== branchId) {
        fail("NOT_FOUND", "Carpet payment not found");
      }
      const order = await ctx.db.get("carpetOrders", payment.orderId);
      return {
        at: payment.receivedAt,
        direction: "inflow",
        flowType: "revenue",
        amountCents: payment.amountCents,
        category: "Carpet cleaning",
        method: payment.method,
        description: `Carpet order receipt${order ? ` ${order.number}` : ""}`,
        employeeName: payment.receivedByName,
      };
    }
    case "bill_payment": {
      const payment = await ctx.db.get(
        "financeBillPayments",
        source.paymentId,
      );
      const bill = payment
        ? await ctx.db.get("financeBills", payment.billId)
        : null;
      if (!payment || payment.branchId !== branchId || !bill) {
        fail("NOT_FOUND", "Bill payment not found");
      }
      return {
        at: payment.paidAt,
        direction: "outflow",
        flowType: "expense",
        amountCents: payment.amountCents,
        category: bill.category,
        method: payment.method,
        description: `${bill.kind === "supplier_bill" ? "Supplier bill" : "Expense"} ${bill.number}: ${bill.description}`,
        employeeName: payment.paidByName,
      };
    }
  }
}

export const workspace = query({
  args: {
    branchId: v.id("branches"),
    from: v.string(),
    to: v.string(),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "finance.view");
    branchScope(staff, args.branchId);
    dateBounds(args.from, args.to);
    const branch = await ctx.db.get("branches", args.branchId);
    if (!branch) fail("NOT_FOUND", "Branch not found");

    const [
      ledgerResult,
      bills,
      invoices,
      washJobs,
      carpetOrders,
      purchaseOrders,
      suppliers,
      reconciliations,
      matches,
      business,
      shifts,
    ] = await Promise.all([
      ledgerForRange(ctx, args.branchId, args.from, args.to),
      ctx.db
        .query("financeBills")
        .withIndex("by_branchId_and_createdAt", (q) =>
          q.eq("branchId", args.branchId),
        )
        .order("desc")
        .take(501),
      ctx.db
        .query("billingInvoices")
        .withIndex("by_branchId_and_createdAt", (q) =>
          q.eq("branchId", args.branchId),
        )
        .order("desc")
        .take(501),
      ctx.db
        .query("washJobs")
        .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
        .order("desc")
        .take(501),
      ctx.db
        .query("carpetOrders")
        .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
        .order("desc")
        .take(501),
      ctx.db
        .query("inventoryPurchaseOrders")
        .withIndex("by_branchId_and_createdAt", (q) =>
          q.eq("branchId", args.branchId),
        )
        .order("desc")
        .take(200),
      ctx.db
        .query("inventorySuppliers")
        .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
        .take(200),
      ctx.db
        .query("financeReconciliations")
        .withIndex("by_branchId_and_createdAt", (q) =>
          q.eq("branchId", args.branchId),
        )
        .order("desc")
        .take(50),
      ctx.db
        .query("financeReconciliationMatches")
        .withIndex("by_branchId_and_sourceKey", (q) =>
          q.eq("branchId", args.branchId),
        )
        .take(1001),
      staff.employee.workspaceId
        ? ctx.db
            .query("businessSettings")
            .withIndex("by_workspaceId", (q) =>
              q.eq("workspaceId", staff.employee.workspaceId),
            )
            .first()
        : ctx.db.query("businessSettings").first(),
      staff.permissions.includes("billing.shifts.approve")
        ? ctx.db
            .query("cashierShifts")
            .withIndex("by_branchId_and_status", (q) =>
              q
                .eq("branchId", args.branchId)
                .eq("status", "pending_approval"),
            )
            .order("desc")
            .take(100)
        : Promise.resolve([]),
    ]);

    const receivables = [
      ...invoices.slice(0, 500).flatMap((invoice) => {
        if (invoice.status === "draft" || invoice.status === "cancelled") {
          return [];
        }
        const balanceCents = Math.max(
          0,
          invoice.totalCents -
            invoice.creditedCents -
            invoice.paidCents +
            invoice.refundedCents,
        );
        return balanceCents > 0
          ? [
              {
                kind: "pos_invoice" as const,
                id: invoice._id,
                number: invoice.number,
                customerName: invoice.customerName,
                amountCents: invoice.totalCents,
                paidCents: invoice.paidCents,
                balanceCents,
                dueDate: invoice.dueDate ?? invoice.createdAt.slice(0, 10),
                status: invoice.status,
              },
            ]
          : [];
      }),
      ...washJobs.slice(0, 500).flatMap((job) => {
        const balanceCents = Math.max(0, job.totalCents - job.paidCents);
        return job.status !== "cancelled" && balanceCents > 0
          ? [
              {
                kind: "wash_job" as const,
                id: job._id,
                number: job.number,
                customerName: job.customerName,
                amountCents: job.totalCents,
                paidCents: job.paidCents,
                balanceCents,
                dueDate: job.arrivedAt.slice(0, 10),
                status: job.status,
              },
            ]
          : [];
      }),
      ...carpetOrders.slice(0, 500).flatMap((order) => {
        const balanceCents = Math.max(0, order.totalCents - (order.paidCents ?? 0));
        return order.quoteStatus === "approved" && balanceCents > 0
          ? [
              {
                kind: "carpet_order" as const,
                id: order._id,
                number: order.number,
                customerName: order.customerName,
                amountCents: order.totalCents,
                paidCents: order.paidCents ?? 0,
                balanceCents,
                dueDate: order.expectedCompletionDate,
                status: order.quoteStatus ?? "not_shared",
              },
            ]
          : [];
      }),
    ].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const payables = bills.slice(0, 500).flatMap((bill) => {
      const balanceCents = Math.max(0, bill.amountCents - bill.paidCents);
      return (
        (bill.status === "approved" || bill.status === "partially_paid") &&
        balanceCents > 0
      )
        ? [
            {
              ...bill,
              balanceCents,
            },
          ]
        : [];
    });

    const revenueByCategory = new Map<string, number>();
    const expenseByCategory = new Map<string, number>();
    let grossIncomeCents = 0;
    let refundsCents = 0;
    let expenseCents = 0;
    let cashInCents = 0;
    let cashOutCents = 0;
    const daily = new Map<
      string,
      { day: string; inflowCents: number; outflowCents: number }
    >();
    for (const item of ledgerResult.entries) {
      const day = businessDay(new Date(item.at));
      const row = daily.get(day) ?? {
        day,
        inflowCents: 0,
        outflowCents: 0,
      };
      if (item.direction === "inflow") {
        cashInCents += item.amountCents;
        row.inflowCents += item.amountCents;
      } else {
        cashOutCents += item.amountCents;
        row.outflowCents += item.amountCents;
      }
      if (item.flowType === "revenue") {
        grossIncomeCents += item.amountCents;
        revenueByCategory.set(
          item.category,
          (revenueByCategory.get(item.category) ?? 0) + item.amountCents,
        );
      } else if (item.flowType === "refund") {
        refundsCents += item.amountCents;
      } else {
        expenseCents += item.amountCents;
        expenseByCategory.set(
          item.category,
          (expenseByCategory.get(item.category) ?? 0) + item.amountCents,
        );
      }
      daily.set(row.day, row);
    }
    const reconciliationViews = await Promise.all(
      reconciliations.map(async (reconciliation) => {
        const reconciliationMatches = await ctx.db
          .query("financeReconciliationMatches")
          .withIndex("by_reconciliationId", (q) =>
            q.eq("reconciliationId", reconciliation._id),
          )
          .take(500);
        const matchedInCents = reconciliationMatches
          .filter((match) => match.direction === "inflow")
          .reduce((sum, match) => sum + match.amountCents, 0);
        const matchedOutCents = reconciliationMatches
          .filter((match) => match.direction === "outflow")
          .reduce((sum, match) => sum + match.amountCents, 0);
        const calculatedBalanceCents =
          reconciliation.openingBalanceCents +
          matchedInCents -
          matchedOutCents;
        return {
          ...reconciliation,
          matchCount: reconciliationMatches.length,
          matchedInCents,
          matchedOutCents,
          calculatedBalanceCents,
          differenceCents:
            reconciliation.closingBalanceCents - calculatedBalanceCents,
        };
      }),
    );
    return {
      branch,
      currency: business?.currency ?? "KES",
      ledger: ledgerResult.entries,
      ledgerTruncated: ledgerResult.truncated,
      summary: {
        grossIncomeCents,
        refundsCents,
        expenseCents,
        netProfitCents: grossIncomeCents - refundsCents - expenseCents,
        cashInCents,
        cashOutCents,
        netCashFlowCents: cashInCents - cashOutCents,
        revenueByCategory: [...revenueByCategory].map(([category, cents]) => ({
          category,
          cents,
        })),
        expenseByCategory: [...expenseByCategory].map(([category, cents]) => ({
          category,
          cents,
        })),
        dailyCashFlow: [...daily.values()].sort((a, b) =>
          a.day.localeCompare(b.day),
        ),
      },
      receivables,
      payables,
      bills: bills.slice(0, 500),
      balanceListsTruncated:
        bills.length > 500 ||
        invoices.length > 500 ||
        washJobs.length > 500 ||
        carpetOrders.length > 500,
      suppliers: suppliers.filter((supplier) => supplier.active),
      purchaseOrders,
      reconciliations: reconciliationViews,
      matchedSourceKeys: matches.map((match) => match.sourceKey),
      matchedEntries: matches.map((match) => ({
        id: match._id,
        sourceKey: match.sourceKey,
        reconciliationId: match.reconciliationId,
      })),
      matchesTruncated: matches.length > 1000,
      cashierShifts: shifts,
    };
  },
});

export const saveBill = mutation({
  args: {
    branchId: v.id("branches"),
    kind: v.union(v.literal("expense"), v.literal("supplier_bill")),
    category: v.string(),
    description: v.string(),
    payeeName: v.string(),
    supplierId: v.optional(v.id("inventorySuppliers")),
    purchaseOrderId: v.optional(v.id("inventoryPurchaseOrders")),
    supplierInvoiceNumber: v.optional(v.string()),
    amountCents: v.number(),
    dueDate: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"financeBills">> => {
    const staff = await requirePermission(ctx, "finance.manage");
    branchScope(staff, args.branchId);
    const category = requireText(args.category, "Expense category", 60);
    const description = requireText(args.description, "Description", 200);
    let payeeName = requireText(args.payeeName, "Payee", 100);
    const amountCents = amount(args.amountCents, "Amount");
    if (args.dueDate && !isDay(args.dueDate)) {
      fail("BAD_REQUEST", "Due date must use YYYY-MM-DD format");
    }
    let supplierId: Id<"inventorySuppliers"> | undefined;
    if (args.supplierId) {
      const supplier = await ctx.db.get(
        "inventorySuppliers",
        args.supplierId,
      );
      if (!supplier || supplier.branchId !== args.branchId) {
        fail("BAD_REQUEST", "Choose a supplier from this branch");
      }
      supplierId = supplier._id;
      payeeName = supplier.name;
    }
    if (args.kind === "supplier_bill" && !supplierId) {
      fail("BAD_REQUEST", "Choose a supplier for a supplier bill");
    }
    if (args.purchaseOrderId) {
      const order = await ctx.db.get(
        "inventoryPurchaseOrders",
        args.purchaseOrderId,
      );
      if (
        !order ||
        order.branchId !== args.branchId ||
        order.status === "cancelled" ||
        !supplierId ||
        order.supplierId !== supplierId
      ) {
        fail("BAD_REQUEST", "Choose a valid purchase order for this supplier");
      }
    }
    const numberValue = await bumpCounter(
      ctx,
      "sequence:financeBill",
      1,
      staff.employee.workspaceId,
    );
    const number = `FIN-${String(numberValue).padStart(6, "0")}`;
    const billId = await ctx.db.insert("financeBills", {
      number,
      branchId: args.branchId,
      kind: args.kind,
      category,
      description,
      payeeName,
      supplierId,
      purchaseOrderId: args.purchaseOrderId,
      supplierInvoiceNumber: optionalText(
        args.supplierInvoiceNumber,
        "Supplier invoice number",
        80,
      ),
      amountCents,
      paidCents: 0,
      dueDate: args.dueDate,
      status: "pending_approval",
      createdAt: new Date().toISOString(),
      createdByEmployeeId: staff.employee._id,
      createdByName: staff.employee.fullName,
    });
    await logAudit(ctx, staff, {
      action: "finance.billSubmitted",
      entityType: "financeBill",
      entityId: billId,
      summary: `Submitted ${args.kind === "supplier_bill" ? "supplier bill" : "expense"} ${number} for approval`,
      branchId: args.branchId,
    });
    return billId;
  },
});

export const decideBill = mutation({
  args: {
    billId: v.id("financeBills"),
    decision: v.union(v.literal("approve"), v.literal("reject")),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "finance.approve");
    const bill = await ctx.db.get("financeBills", args.billId);
    if (!bill) fail("NOT_FOUND", "Expense or bill not found");
    branchScope(staff, bill.branchId);
    if (bill.status !== "pending_approval") {
      fail("CONFLICT", "This expense or bill is no longer awaiting approval");
    }
    if (bill.createdByEmployeeId === staff.employee._id) {
      fail("FORBIDDEN", "You cannot approve or reject your own submission");
    }
    const note = optionalText(args.note, "Approval note", 300);
    if (args.decision === "reject" && !note) {
      fail("BAD_REQUEST", "Add a reason when rejecting an expense or bill");
    }
    if (args.decision === "approve") {
      await ctx.db.patch("financeBills", bill._id, {
        status: "approved",
        approvedAt: new Date().toISOString(),
        approvedByEmployeeId: staff.employee._id,
        approvedByName: staff.employee.fullName,
        approvalNote: note,
      });
    } else {
      await ctx.db.patch("financeBills", bill._id, {
        status: "rejected",
        rejectedAt: new Date().toISOString(),
        rejectedByName: staff.employee.fullName,
        rejectionReason: note,
      });
    }
    await logAudit(ctx, staff, {
      action: `finance.bill${args.decision === "approve" ? "Approved" : "Rejected"}`,
      entityType: "financeBill",
      entityId: bill._id,
      summary: `${args.decision === "approve" ? "Approved" : "Rejected"} ${bill.number}${note ? `: ${note}` : ""}`,
      branchId: bill.branchId,
    });
    return null;
  },
});

export const payBill = mutation({
  args: {
    billId: v.id("financeBills"),
    amountCents: v.number(),
    method: financePaymentMethod,
    reference: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "finance.transact");
    const bill = await ctx.db.get("financeBills", args.billId);
    if (!bill) fail("NOT_FOUND", "Expense or bill not found");
    branchScope(staff, bill.branchId);
    if (bill.status !== "approved" && bill.status !== "partially_paid") {
      fail("BAD_REQUEST", "Only approved expenses or bills can be paid");
    }
    const amountCents = amount(args.amountCents, "Payment amount");
    const balanceCents = bill.amountCents - bill.paidCents;
    if (amountCents > balanceCents) {
      fail("BAD_REQUEST", "Payment exceeds the outstanding bill balance");
    }
    const reference = optionalReference(args.method, args.reference);
    const referenceKey =
      args.method !== "cash" && reference
        ? `${args.method}:${reference}`
        : undefined;
    await assertUniquePaymentReference(ctx, referenceKey);
    const paidAt = new Date().toISOString();
    const paymentId = await ctx.db.insert("financeBillPayments", {
      billId: bill._id,
      branchId: bill.branchId,
      amountCents,
      method: args.method,
      reference,
      referenceKey,
      paidAt,
      paidByEmployeeId: staff.employee._id,
      paidByName: staff.employee.fullName,
    });
    const paidCents = bill.paidCents + amountCents;
    await ctx.db.patch("financeBills", bill._id, {
      paidCents,
      status: paidCents >= bill.amountCents ? "paid" : "partially_paid",
    });
    await logAudit(ctx, staff, {
      action: "finance.billPaymentRecorded",
      entityType: "financeBillPayment",
      entityId: paymentId,
      summary: `Paid ${amountCents} cents toward ${bill.number}`,
      branchId: bill.branchId,
    });
    return null;
  },
});

export const recordCarpetPayment = mutation({
  args: {
    orderId: v.id("carpetOrders"),
    amountCents: v.number(),
    method: financePaymentMethod,
    reference: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "finance.transact");
    const order = await ctx.db.get("carpetOrders", args.orderId);
    if (!order) fail("NOT_FOUND", "Carpet order not found");
    branchScope(staff, order.branchId);
    if (order.quoteStatus !== "approved") {
      fail("BAD_REQUEST", "The customer must approve the carpet quote first");
    }
    const amountCents = amount(args.amountCents, "Receipt amount");
    const balanceCents = order.totalCents - (order.paidCents ?? 0);
    if (amountCents > balanceCents) {
      fail("BAD_REQUEST", "Receipt exceeds the carpet order balance");
    }
    const reference = optionalReference(args.method, args.reference);
    const referenceKey =
      args.method !== "cash" && reference
        ? `${args.method}:${reference}`
        : undefined;
    await assertUniquePaymentReference(ctx, referenceKey);
    const receivedAt = new Date().toISOString();
    const paymentId = await ctx.db.insert("carpetPayments", {
      orderId: order._id,
      branchId: order.branchId,
      amountCents,
      method: args.method,
      reference,
      referenceKey,
      receivedAt,
      receivedByEmployeeId: staff.employee._id,
      receivedByName: staff.employee.fullName,
    });
    await ctx.db.patch("carpetOrders", order._id, {
      paidCents: (order.paidCents ?? 0) + amountCents,
    });
    await logAudit(ctx, staff, {
      action: "finance.carpetPaymentReceived",
      entityType: "carpetOrder",
      entityId: order._id,
      summary: `Received ${amountCents} cents for carpet order ${order.number}`,
      branchId: order.branchId,
    });
    return paymentId;
  },
});

export const createReconciliation = mutation({
  args: {
    branchId: v.id("branches"),
    accountName: v.string(),
    statementStart: v.string(),
    statementEnd: v.string(),
    openingBalanceCents: v.number(),
    closingBalanceCents: v.number(),
  },
  handler: async (ctx, args): Promise<Id<"financeReconciliations">> => {
    const staff = await requirePermission(ctx, "finance.reconcile");
    branchScope(staff, args.branchId);
    const accountName = requireText(args.accountName, "Account name", 100);
    dateBounds(args.statementStart, args.statementEnd);
    for (const [label, value] of [
      ["Opening balance", args.openingBalanceCents],
      ["Closing balance", args.closingBalanceCents],
    ] as const) {
      if (!Number.isSafeInteger(value) || value < 0) {
        fail("BAD_REQUEST", `${label} must be zero or a positive amount`);
      }
    }
    const reconciliationId = await ctx.db.insert("financeReconciliations", {
      branchId: args.branchId,
      accountName,
      statementStart: args.statementStart,
      statementEnd: args.statementEnd,
      openingBalanceCents: args.openingBalanceCents,
      closingBalanceCents: args.closingBalanceCents,
      status: "open",
      createdAt: new Date().toISOString(),
      createdByEmployeeId: staff.employee._id,
      createdByName: staff.employee.fullName,
    });
    await logAudit(ctx, staff, {
      action: "finance.reconciliationCreated",
      entityType: "financeReconciliation",
      entityId: reconciliationId,
      summary: `Started ${accountName} reconciliation for ${args.statementStart}–${args.statementEnd}`,
      branchId: args.branchId,
    });
    return reconciliationId;
  },
});

export const matchLedgerEntry = mutation({
  args: {
    reconciliationId: v.id("financeReconciliations"),
    source: ledgerSource,
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "finance.reconcile");
    const reconciliation = await ctx.db.get(
      "financeReconciliations",
      args.reconciliationId,
    );
    if (!reconciliation) fail("NOT_FOUND", "Reconciliation not found");
    branchScope(staff, reconciliation.branchId);
    if (reconciliation.status !== "open") {
      fail("CONFLICT", "This reconciliation is already completed");
    }
    const sourceInfo = await resolveLedgerSource(
      ctx,
      reconciliation.branchId,
      args.source,
    );
    if (
      businessDay(new Date(sourceInfo.at)) < reconciliation.statementStart ||
      businessDay(new Date(sourceInfo.at)) > reconciliation.statementEnd
    ) {
      fail("BAD_REQUEST", "Transaction falls outside this statement period");
    }
    const existingMatches = await ctx.db
      .query("financeReconciliationMatches")
      .withIndex("by_reconciliationId", (q) =>
        q.eq("reconciliationId", reconciliation._id),
      )
      .take(500);
    if (existingMatches.length >= 500) {
      fail("BAD_REQUEST", "This reconciliation has reached its 500-entry limit");
    }
    const key = sourceKey(args.source);
    const duplicate = await ctx.db
      .query("financeReconciliationMatches")
      .withIndex("by_branchId_and_sourceKey", (q) =>
        q.eq("branchId", reconciliation.branchId).eq("sourceKey", key),
      )
      .first();
    if (duplicate) {
      fail("CONFLICT", "This ledger transaction is already matched");
    }
    const matchId = await ctx.db.insert("financeReconciliationMatches", {
      branchId: reconciliation.branchId,
      reconciliationId: reconciliation._id,
      sourceKey: key,
      amountCents: sourceInfo.amountCents,
      direction: sourceInfo.direction,
      occurredAt: sourceInfo.at,
      description: sourceInfo.description,
      matchedAt: new Date().toISOString(),
      matchedByName: staff.employee.fullName,
    });
    await logAudit(ctx, staff, {
      action: "finance.ledgerEntryMatched",
      entityType: "financeReconciliation",
      entityId: reconciliation._id,
      summary: `Matched ${sourceInfo.description} to ${reconciliation.accountName}`,
      branchId: reconciliation.branchId,
    });
    return matchId;
  },
});

export const unmatchLedgerEntry = mutation({
  args: { matchId: v.id("financeReconciliationMatches") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "finance.reconcile");
    const match = await ctx.db.get(
      "financeReconciliationMatches",
      args.matchId,
    );
    if (!match) fail("NOT_FOUND", "Matched transaction not found");
    branchScope(staff, match.branchId);
    const reconciliation = await ctx.db.get(
      "financeReconciliations",
      match.reconciliationId,
    );
    if (!reconciliation || reconciliation.status !== "open") {
      fail("CONFLICT", "Only open reconciliations can be changed");
    }
    await ctx.db.delete("financeReconciliationMatches", match._id);
    await logAudit(ctx, staff, {
      action: "finance.ledgerEntryUnmatched",
      entityType: "financeReconciliation",
      entityId: reconciliation._id,
      summary: `Unmatched ${match.description} from ${reconciliation.accountName}`,
      branchId: reconciliation.branchId,
    });
    return null;
  },
});

export const completeReconciliation = mutation({
  args: {
    reconciliationId: v.id("financeReconciliations"),
    varianceNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "finance.reconcile");
    const reconciliation = await ctx.db.get(
      "financeReconciliations",
      args.reconciliationId,
    );
    if (!reconciliation) fail("NOT_FOUND", "Reconciliation not found");
    branchScope(staff, reconciliation.branchId);
    if (reconciliation.status !== "open") {
      fail("CONFLICT", "This reconciliation is already completed");
    }
    const matches = await ctx.db
      .query("financeReconciliationMatches")
      .withIndex("by_reconciliationId", (q) =>
        q.eq("reconciliationId", reconciliation._id),
      )
      .take(500);
    const calculatedBalanceCents =
      reconciliation.openingBalanceCents +
      matches.reduce(
        (sum, match) =>
          sum + (match.direction === "inflow" ? match.amountCents : -match.amountCents),
        0,
      );
    const varianceCents =
      reconciliation.closingBalanceCents - calculatedBalanceCents;
    const ledger = await ledgerForRange(
      ctx,
      reconciliation.branchId,
      reconciliation.statementStart,
      reconciliation.statementEnd,
    );
    if (ledger.truncated) {
      fail(
        "BAD_REQUEST",
        "Narrow the statement period before completing this reconciliation",
      );
    }
    const matchedSourceKeys = new Set(matches.map((match) => match.sourceKey));
    const unmatchedCount = ledger.entries.filter(
      (item) =>
        item.method !== "cash" && !matchedSourceKeys.has(item.sourceKey),
    ).length;
    const varianceNote = optionalText(
      args.varianceNote,
      "Variance explanation",
      500,
    );
    if ((varianceCents !== 0 || unmatchedCount > 0) && !varianceNote) {
      fail(
        "BAD_REQUEST",
        "Explain the remaining statement variance or unmatched ledger entries",
      );
    }
    await ctx.db.patch("financeReconciliations", reconciliation._id, {
      status: "completed",
      completedAt: new Date().toISOString(),
      completedByName: staff.employee.fullName,
      varianceCents,
      varianceNote,
      unmatchedCount,
    });
    await logAudit(ctx, staff, {
      action: "finance.reconciliationCompleted",
      entityType: "financeReconciliation",
      entityId: reconciliation._id,
      summary: `Completed ${reconciliation.accountName} reconciliation with ${varianceCents} cents variance and ${unmatchedCount} unmatched entries`,
      branchId: reconciliation.branchId,
    });
    return { varianceCents, unmatchedCount };
  },
});
