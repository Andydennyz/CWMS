import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import { addDays } from "./shared/time";
import { setUpBusiness } from "./test.helpers";

function today() {
  return new Date().toISOString().slice(0, 10);
}

describe("finance", () => {
  it("requires a different approver and records only actual partial payments in cash-basis reports", async () => {
    const { owner, mainBranch, otherBranch, hire } = await setUpBusiness();
    const financeManager = await hire(
      "Finance Manager",
      "finance@example.com",
    );
    await expect(
      financeManager.mutation(api.finance.saveBill, {
        branchId: otherBranch,
        kind: "expense",
        category: "Utilities",
        description: "Cross-branch bill",
        payeeName: "Utility provider",
        amountCents: 2_000,
      }),
    ).rejects.toThrow("own branch");
    const billId = await financeManager.mutation(api.finance.saveBill, {
      branchId: mainBranch,
      kind: "expense",
      category: "Utilities",
      description: "Water bill",
      payeeName: "Water company",
      amountCents: 2_000,
    });

    await expect(
      financeManager.mutation(api.finance.decideBill, {
        billId,
        decision: "approve",
      }),
    ).rejects.toThrow("your own submission");
    await expect(
      financeManager.mutation(api.finance.payBill, {
        billId,
        amountCents: 500,
        method: "cash",
      }),
    ).rejects.toThrow("Only approved");

    await owner.mutation(api.finance.decideBill, {
      billId,
      decision: "approve",
    });
    await financeManager.mutation(api.finance.payBill, {
      billId,
      amountCents: 500,
      method: "cash",
    });
    await expect(
      financeManager.mutation(api.finance.payBill, {
        billId,
        amountCents: 1_501,
        method: "cash",
      }),
    ).rejects.toThrow("exceeds the outstanding");

    const workspace = await owner.query(api.finance.workspace, {
      branchId: mainBranch,
      from: addDays(today(), -1),
      to: addDays(today(), 1),
    });
    expect(workspace.summary.expenseCents).toBe(500);
    expect(workspace.summary.netProfitCents).toBe(-500);
    expect(workspace.payables[0]).toMatchObject({
      _id: billId,
      amountCents: 2_000,
      paidCents: 500,
      balanceCents: 1_500,
      status: "partially_paid",
    });
    expect(workspace.ledger).toHaveLength(1);
    expect(workspace.ledger[0]).toMatchObject({
      direction: "outflow",
      flowType: "expense",
      amountCents: 500,
      category: "Utilities",
    });
  });

  it("requires an explanation for statement variance and prevents duplicate ledger matches", async () => {
    const { owner, mainBranch, hire } = await setUpBusiness();
    const financeManager = await hire(
      "Finance Manager",
      "reconcile@example.com",
    );
    const billId = await financeManager.mutation(api.finance.saveBill, {
      branchId: mainBranch,
      kind: "expense",
      category: "Rent",
      description: "Office rent",
      payeeName: "Landlord",
      amountCents: 1_000,
    });
    await owner.mutation(api.finance.decideBill, {
      billId,
      decision: "approve",
    });
    await financeManager.mutation(api.finance.payBill, {
      billId,
      amountCents: 500,
      method: "bank",
      reference: "TRX-001",
    });
    const secondBillId = await financeManager.mutation(
      api.finance.saveBill,
      {
        branchId: mainBranch,
        kind: "expense",
        category: "Rent",
        description: "Storage rent",
        payeeName: "Second landlord",
        amountCents: 1_000,
      },
    );
    await owner.mutation(api.finance.decideBill, {
      billId: secondBillId,
      decision: "approve",
    });
    await expect(
      financeManager.mutation(api.finance.payBill, {
        billId: secondBillId,
        amountCents: 100,
        method: "bank",
        reference: " trx-001 ",
      }),
    ).rejects.toThrow("already recorded");
    const reportFrom = addDays(today(), -1);
    const reportTo = addDays(today(), 1);
    const workspace = await owner.query(api.finance.workspace, {
      branchId: mainBranch,
      from: reportFrom,
      to: reportTo,
    });
    const ledgerEntry = workspace.ledger[0];
    if (!ledgerEntry) throw new Error("Expected the bill payment in the ledger");
    const reconciliationId = await owner.mutation(
      api.finance.createReconciliation,
      {
        branchId: mainBranch,
        accountName: "Main bank",
        statementStart: reportFrom,
        statementEnd: reportTo,
        openingBalanceCents: 5_000,
        closingBalanceCents: 5_000,
      },
    );
    await owner.mutation(api.finance.matchLedgerEntry, {
      reconciliationId,
      source: ledgerEntry.source,
    });
    await expect(
      owner.mutation(api.finance.matchLedgerEntry, {
        reconciliationId,
        source: ledgerEntry.source,
      }),
    ).rejects.toThrow("already matched");
    await expect(
      owner.mutation(api.finance.completeReconciliation, {
        reconciliationId,
      }),
    ).rejects.toThrow("Explain the remaining");
    await owner.mutation(api.finance.completeReconciliation, {
      reconciliationId,
      varianceNote: "Bank transaction is still pending",
    });
    const updated = await owner.query(api.finance.workspace, {
      branchId: mainBranch,
      from: reportFrom,
      to: reportTo,
    });
    expect(updated.reconciliations[0]).toMatchObject({
      status: "completed",
      varianceCents: 500,
      varianceNote: "Bank transaction is still pending",
    });
  });

  it("records carpet receipts only after quote approval and keeps the remaining receivable", async () => {
    const { t, owner, mainBranch, hire } = await setUpBusiness();
    const financeManager = await hire(
      "Finance Manager",
      "carpet-finance@example.com",
    );
    const customerId = await owner.mutation(api.customers.mutations.create, {
      customer: {
        fullName: "Jane Wanjiru",
        phone: "0712345678",
        category: "individual",
        preferredChannel: "sms",
        status: "active",
        branchId: mainBranch,
      },
    });
    const pricingRuleId = await owner.mutation(
      api.carpet.setup.savePricingRule,
      {
        branchId: mainBranch,
        category: "Wool",
        method: "Deep wash",
        rateCentsPerSquareMeter: 10_000,
        minimumChargeCents: 0,
        active: true,
      },
    );
    await owner.mutation(api.carpet.setup.saveSettings, {
      branchId: mainBranch,
      transportFeeCents: 0,
      minimumOrderCents: 0,
    });
    const orderId = await owner.mutation(api.carpet.orders.create, {
      branchId: mainBranch,
      customer: { kind: "existing", customerId },
      pickupLocation: "Westlands",
      deliveryLocation: "Westlands",
      pickupDate: today(),
      expectedCompletionDate: addDays(today(), 3),
      chargeTransport: false,
      discountCents: 0,
      carpets: [
        {
          description: "Living room rug",
          length: 2,
          width: 3,
          unit: "m",
          pricingRuleId,
          extraIds: [],
        },
      ],
    });
    await expect(
      financeManager.mutation(api.finance.recordCarpetPayment, {
        orderId,
        amountCents: 10_000,
        method: "cash",
      }),
    ).rejects.toThrow("approve the carpet quote");
    await t.run(async (ctx) => {
      await ctx.db.patch("carpetOrders", orderId, { quoteStatus: "approved" });
    });
    await financeManager.mutation(api.finance.recordCarpetPayment, {
      orderId,
      amountCents: 10_000,
      method: "cash",
    });
    const workspace = await owner.query(api.finance.workspace, {
      branchId: mainBranch,
      from: addDays(today(), -1),
      to: addDays(today(), 1),
    });
    expect(workspace.receivables).toContainEqual(
      expect.objectContaining({
        kind: "carpet_order",
        id: orderId,
        paidCents: 10_000,
        balanceCents: 50_000,
      }),
    );
  });

  it("upgrades existing system roles and creates Finance Manager without dropping custom grants", async () => {
    const { t, owner } = await setUpBusiness();
    const roles = await owner.query(api.staff.roles.list, {});
    const accountant = roles.find((role) => role.name === "Accountant");
    const financeManager = roles.find(
      (role) => role.name === "Finance Manager",
    );
    if (!accountant || !financeManager) {
      throw new Error("Expected default finance roles");
    }
    await t.run(async (ctx) => {
      await ctx.db.patch("roles", accountant._id, {
        permissions: ["customers.export"],
      });
      await ctx.db.delete("roles", financeManager._id);
    });
    await t.mutation(internal.migrations.addFinancePermissions, {});
    const migrated = await owner.query(api.staff.roles.list, {});
    expect(
      migrated.find((role) => role._id === accountant._id)?.permissions,
    ).toEqual(
      expect.arrayContaining(["customers.export", "finance.view", "finance.reconcile"]),
    );
    expect(migrated.find((role) => role.name === "Finance Manager")).toMatchObject({
      system: true,
      permissions: expect.arrayContaining([
        "finance.view",
        "finance.manage",
        "finance.approve",
        "finance.transact",
        "finance.reconcile",
      ]),
    });
  });
});
