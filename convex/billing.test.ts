import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { BillingPaymentMethod } from "./shared/billing";
import { setUpBusiness } from "./test.helpers";

async function setUpBilling() {
  const { t, owner, mainBranch, hire } = await setUpBusiness();
  const cashier = await hire("Cashier", "billing-cashier@example.com");
  const itemId = await owner.mutation(api.billing.saveCatalogItem, {
    branchId: mainBranch,
    name: "Full wash",
    kind: "service",
    division: "car_wash",
    priceCents: 1000,
    taxable: true,
    active: true,
  });
  await owner.mutation(api.billing.saveSettings, {
    taxName: "VAT",
    taxRateBps: 1600,
    invoicePrefix: "INV",
    receiptFooter: "Thank you",
    enabledPaymentMethods: ["cash", "mpesa", "bank", "card", "paystack"],
  });
  const shiftId = await cashier.mutation(api.billing.openShift, {
    branchId: mainBranch,
    openingFloatCents: 5000,
  });
  return { t, owner, cashier, mainBranch, itemId, shiftId };
}

function invoiceArgs(
  branchId: Id<"branches">,
  itemId: Id<"billingCatalog">,
  overrides: {
    items?: Array<{
      catalogItemId: Id<"billingCatalog">;
      quantity: number;
      discountCents: number;
    }>;
    payments?: Array<{
      amountCents: number;
      method: BillingPaymentMethod;
      reference?: string;
    }>;
    gatewayPayment?: { amountCents: number; email: string };
    saveAsDraft?: boolean;
    creditReason?: string;
    discountReason?: string;
  } = {},
) {
  return {
    branchId,
    division: "car_wash" as const,
    customerName: "Walk-in customer",
    items: [{ catalogItemId: itemId, quantity: 1, discountCents: 0 }],
    payments: [],
    ...overrides,
  };
}

describe("POS and billing", () => {
  it("calculates tax and records split tender against one invoice and shift", async () => {
    const { owner, cashier, mainBranch, itemId, shiftId } =
      await setUpBilling();
    const invoiceId = await cashier.mutation(
      api.billing.createInvoice,
      invoiceArgs(mainBranch, itemId, {
        payments: [
          { amountCents: 500, method: "cash" },
          { amountCents: 660, method: "mpesa", reference: "AB12345678" },
        ],
      }),
    );
    const invoice = await owner.query(api.billing.getInvoice, { invoiceId });
    expect(invoice).toMatchObject({
      number: "INV-000001",
      subtotalCents: 1000,
      taxCents: 160,
      totalCents: 1160,
      paidCents: 1160,
      balanceCents: 0,
      status: "paid",
      payments: [
        { amountCents: 500, method: "cash" },
        { amountCents: 660, method: "mpesa", reference: "AB12345678" },
      ],
    });
    expect(await owner.query(api.billing.myShift, {})).toBeNull();
    const shift = await owner.query(api.billing.shiftQueue, {
      branchId: mainBranch,
    });
    expect(shift).toEqual([]);
    const stored = await cashier.query(api.billing.myShift, {});
    expect(stored?._id).toBe(shiftId);
    expect(stored).toMatchObject({
      cashReceivedCents: 500,
      nonCashReceivedCents: 660,
    });
  });

  it("rejects reused payment references and amounts above the balance", async () => {
    const { owner, cashier, mainBranch, itemId } = await setUpBilling();
    await cashier.mutation(
      api.billing.createInvoice,
      invoiceArgs(mainBranch, itemId, {
        payments: [
          { amountCents: 1160, method: "mpesa", reference: "AB12345678" },
        ],
      }),
    );
    await expect(
      cashier.mutation(
        api.billing.createInvoice,
        invoiceArgs(mainBranch, itemId, {
          payments: [
            { amountCents: 1160, method: "mpesa", reference: "AB12345678" },
          ],
        }),
      ),
    ).rejects.toThrow("already recorded");
    const invoiceId = await owner.mutation(
      api.billing.createInvoice,
      invoiceArgs(mainBranch, itemId, {
        creditReason: "Approved account balance",
      }),
    );
    await expect(
      cashier.mutation(api.billing.recordInvoicePayment, {
        invoiceId,
        amountCents: 1161,
        method: "cash",
      }),
    ).rejects.toThrow("more than the invoice balance");
  });

  it("only posts Paystack payments after verified settlement", async () => {
    const { owner, cashier, mainBranch, itemId } = await setUpBilling();
    const invoiceId = await cashier.mutation(
      api.billing.createInvoice,
      invoiceArgs(mainBranch, itemId, {
        gatewayPayment: {
          amountCents: 1160,
          email: "customer@example.com",
        },
      }),
    );
    const invoiceBefore = await cashier.query(api.billing.getInvoice, {
      invoiceId,
    });
    expect(invoiceBefore).toMatchObject({
      paidCents: 0,
      balanceCents: 1160,
      status: "issued",
    });
    const request = await cashier.query(api.billing.latestPaystackRequest, {
      invoiceId,
    });
    expect(request).toMatchObject({
      amountCents: 1160,
      currency: "KES",
      email: "customer@example.com",
      status: "pending",
    });
    if (!request) throw new Error("Expected Paystack request");

    await expect(
      cashier.mutation(api.billing.recordInvoicePayment, {
        invoiceId,
        amountCents: 1160,
        method: "paystack",
        reference: request.reference,
      }),
    ).rejects.toThrow("pending Paystack payment");

    await owner.mutation(internal.billing.completePaystackPayment, {
      reference: request.reference,
      returnedReference: request.reference,
      status: "success",
      amountCents: 1160,
      currency: "KES",
      transactionId: "123456789012345678",
      channel: "card",
    });
    await owner.mutation(internal.billing.completePaystackPayment, {
      reference: request.reference,
      returnedReference: request.reference,
      status: "success",
      amountCents: 1160,
      currency: "KES",
    });

    const settled = await owner.query(api.billing.getInvoice, { invoiceId });
    expect(settled).toMatchObject({
      paidCents: 1160,
      balanceCents: 0,
      status: "paid",
      payments: [{ method: "paystack", reference: request.reference }],
    });
    expect(await cashier.query(api.billing.myShift, {})).toMatchObject({
      nonCashReceivedCents: 1160,
    });
  });

  it("does not allow a cashier to manually claim a Paystack payment", async () => {
    const { owner, cashier, mainBranch, itemId } = await setUpBilling();
    const invoiceId = await owner.mutation(
      api.billing.createInvoice,
      invoiceArgs(mainBranch, itemId, {
        creditReason: "Awaiting online payment",
      }),
    );

    await expect(
      cashier.mutation(api.billing.recordInvoicePayment, {
        invoiceId,
        amountCents: 1160,
        method: "paystack",
        reference: "PAYSTACK-FAKE-REFERENCE",
      }),
    ).rejects.toThrow("hosted checkout");
  });

  it("keeps drafts unpaid until an authorised user issues them", async () => {
    const { owner, cashier, mainBranch, itemId } = await setUpBilling();
    const invoiceId = await cashier.mutation(
      api.billing.createInvoice,
      invoiceArgs(mainBranch, itemId, { saveAsDraft: true }),
    );
    expect(
      (await owner.query(api.billing.getInvoice, { invoiceId }))?.status,
    ).toBe("draft");
    await expect(
      cashier.mutation(api.billing.issueDraft, { invoiceId }),
    ).rejects.toThrow("cannot issue");
    await owner.mutation(api.billing.issueDraft, {
      invoiceId,
      creditReason: "Approved business account terms",
    });
    expect(
      (await owner.query(api.billing.getInvoice, { invoiceId }))?.status,
    ).toBe("issued");
  });

  it("requires discount permission and reason and issues a credit note against an unpaid balance", async () => {
    const { owner, cashier, mainBranch, itemId } = await setUpBilling();
    await expect(
      cashier.mutation(
        api.billing.createInvoice,
        invoiceArgs(mainBranch, itemId, {
          payments: [{ amountCents: 500, method: "cash" }],
          creditReason: "Approved customer terms",
          discountReason: "Manager-approved loyalty discount",
          items: [{ catalogItemId: itemId, quantity: 1, discountCents: 100 }],
        }),
      ),
    ).rejects.toThrow("cannot apply invoice discounts");
    const invoiceId = await owner.mutation(
      api.billing.createInvoice,
      invoiceArgs(mainBranch, itemId, {
        creditReason: "Approved customer terms",
        items: [{ catalogItemId: itemId, quantity: 1, discountCents: 100 }],
        discountReason: "Manager-approved loyalty discount",
      }),
    );
    const invoice = await owner.query(api.billing.getInvoice, { invoiceId });
    expect(invoice).toMatchObject({
      discountCents: 100,
      discountReason: "Manager-approved loyalty discount",
      totalCents: 1044,
      balanceCents: 1044,
    });
    await owner.mutation(api.billing.issueCreditNote, {
      invoiceId,
      amountCents: 200,
      reason: "Service adjustment",
    });
    expect(
      await owner.query(api.billing.getInvoice, { invoiceId }),
    ).toMatchObject({
      creditedCents: 200,
      balanceCents: 844,
      creditNotes: [{ amountCents: 200 }],
    });
  });

  it("records refunds against the original payment and cash drawer reconciliation", async () => {
    const { owner, cashier, mainBranch, itemId } = await setUpBilling();
    const invoiceId = await cashier.mutation(
      api.billing.createInvoice,
      invoiceArgs(mainBranch, itemId, {
        payments: [{ amountCents: 1160, method: "cash" }],
      }),
    );
    const invoice = await owner.query(api.billing.getInvoice, { invoiceId });
    const payment = invoice?.payments[0];
    if (!payment) throw new Error("Expected payment entry");
    const managerShiftId = await owner.mutation(api.billing.openShift, {
      branchId: mainBranch,
      openingFloatCents: 500,
    });
    await owner.mutation(api.billing.refundPayment, {
      paymentId: payment._id,
      amountCents: 200,
      reason: "Customer requested partial refund",
    });
    const updated = await owner.query(api.billing.getInvoice, { invoiceId });
    expect(updated).toMatchObject({
      refundedCents: 200,
      balanceCents: 200,
      status: "partial",
      payments: [{ refundedCents: 200 }],
      refunds: [{ amountCents: 200 }],
    });
    const cashierShift = await cashier.query(api.billing.myShift, {});
    expect(cashierShift).toMatchObject({
      cashReceivedCents: 1160,
      cashRefundedCents: 0,
    });
    const managerShift = await owner.query(api.billing.myShift, {});
    expect(managerShift).toMatchObject({
      cashReceivedCents: 0,
      cashRefundedCents: 200,
    });
    expect(managerShift?._id).toBe(managerShiftId);
    const result = await cashier.mutation(api.billing.closeShift, {
      shiftId: cashierShift!._id,
      countedCashCents: 5000 + 1160,
    });
    expect(result).toEqual({ expectedCashCents: 6160, cashVarianceCents: 0 });
    const approval = await owner.query(api.billing.shiftQueue, {
      branchId: mainBranch,
    });
    expect(approval).toHaveLength(1);
    await owner.mutation(api.billing.approveShift, {
      shiftId: approval[0]._id,
      decision: "approve",
    });
    const managerQueue = await owner.query(api.billing.shiftQueue, {
      branchId: mainBranch,
    });
    expect(managerQueue).toHaveLength(0);
  });

  it("requires a reason for a cash variance and manager approval to close the shift", async () => {
    const { owner, cashier, mainBranch, shiftId } = await setUpBilling();
    await expect(
      cashier.mutation(api.billing.closeShift, {
        shiftId,
        countedCashCents: 4900,
      }),
    ).rejects.toThrow("Explain the cash variance");
    await cashier.mutation(api.billing.closeShift, {
      shiftId,
      countedCashCents: 4900,
      note: "One hundred cents short; recorded with the manager",
    });
    const queue = await owner.query(api.billing.shiftQueue, {
      branchId: mainBranch,
    });
    expect(queue[0]).toMatchObject({
      status: "pending_approval",
      cashVarianceCents: -100,
    });
    await owner.mutation(api.billing.approveShift, {
      shiftId,
      decision: "reject",
      note: "Please recount and resubmit",
    });
    const rejected = await cashier.query(api.billing.myShift, {});
    expect(rejected).toMatchObject({ _id: shiftId, status: "rejected" });
    await expect(
      cashier.mutation(api.billing.openShift, {
        branchId: mainBranch,
        openingFloatCents: 0,
      }),
    ).rejects.toThrow("Resolve your previous cashier shift");
    await cashier.mutation(api.billing.reopenRejectedShift, { shiftId });
    expect(await cashier.query(api.billing.myShift, {})).toMatchObject({
      _id: shiftId,
      status: "open",
    });
  });

  it("adds new POS permissions to pre-existing system roles without replacing custom grants", async () => {
    const { t, owner, cashier } = await setUpBilling();
    const role = (await owner.query(api.staff.roles.list, {})).find(
      (item) => item.name === "Cashier",
    );
    if (!role) throw new Error("Cashier role was not seeded");
    const customPermission = "customers.export";
    await t.run(async (ctx) => {
      await ctx.db.patch("roles", role._id, {
        permissions: [customPermission],
      });
    });

    await t.mutation(internal.migrations.addBillingPermissions, {});

    const migrated = await t.run((ctx) => ctx.db.get("roles", role._id));
    expect(migrated?.permissions).toContain(customPermission);
    expect(migrated?.permissions).toContain("pos.view");
    expect(migrated?.permissions).toContain("pos.checkout");
    expect(migrated?.permissions).toContain("billing.shifts");
    expect(await cashier.query(api.billing.settings, {})).toMatchObject({
      invoicePrefix: "INV",
    });
  });
});
