import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { setUpBusiness } from "./test.helpers";

async function addProduct(
  owner: Awaited<ReturnType<typeof setUpBusiness>>["owner"],
  branchId: Id<"branches">,
  sku: string,
  extra: {
    name?: string;
    linkedCatalogItemId?: Id<"billingCatalog">;
    reorderLevel?: number;
  } = {},
) {
  return await owner.mutation(api.inventory.saveProduct, {
    branchId,
    name: extra.name ?? "Wash shampoo",
    sku,
    unit: "litre",
    barcode: `${sku}-BAR`,
    reorderLevel: extra.reorderLevel ?? 1,
    linkedCatalogItemId: extra.linkedCatalogItemId,
    active: true,
  });
}

describe("inventory", () => {
  it("tracks purchase order receipts in stock and the movement ledger", async () => {
    const { owner, mainBranch } = await setUpBusiness();
    const productId = await addProduct(owner, mainBranch, "SHAMP-1");
    const supplierId = await owner.mutation(api.inventory.saveSupplier, {
      branchId: mainBranch,
      name: "Wash Supplies Ltd",
      phone: "0712345678",
      active: true,
    });
    const orderId = await owner.mutation(api.inventory.createPurchaseOrder, {
      branchId: mainBranch,
      supplierId,
      items: [{ productId, quantity: 5, unitCostCents: 2500 }],
    });

    await owner.mutation(api.inventory.receivePurchaseOrder, {
      orderId,
      items: [{ productId, quantity: 2 }],
    });
    let workspace = await owner.query(api.inventory.workspace, {
      branchId: mainBranch,
    });
    expect(workspace.products[0].onHand).toBe(2);
    expect(workspace.purchaseOrders[0].status).toBe("partially_received");
    expect(workspace.movements).toHaveLength(1);

    await owner.mutation(api.inventory.receivePurchaseOrder, {
      orderId,
      items: [{ productId, quantity: 3 }],
    });
    workspace = await owner.query(api.inventory.workspace, {
      branchId: mainBranch,
    });
    expect(workspace.products[0].onHand).toBe(5);
    expect(workspace.purchaseOrders[0].status).toBe("received");
    expect(workspace.movements).toHaveLength(2);
    await expect(
      owner.mutation(api.inventory.receivePurchaseOrder, {
        orderId,
        items: [{ productId, quantity: 1 }],
      }),
    ).rejects.toThrow("cannot receive more");
  });

  it("blocks car-wash work until the required stock is available and only consumes once", async () => {
    const { owner, mainBranch, hire } = await setUpBusiness();
    const productId = await addProduct(owner, mainBranch, "SHAMP-2");
    const serviceId = await owner.mutation(api.washes.setup.saveService, {
      name: "Exterior wash",
      kind: "service",
      pricing: "fixed",
      priceCents: 1000,
      durationMinutes: 20,
      includes: [],
      commissionType: "none",
      commissionValue: 0,
      active: true,
    });
    const ruleId = await owner.mutation(api.inventory.saveConsumptionRule, {
      branchId: mainBranch,
      productId,
      workflow: "car_wash",
      washServiceId: serviceId,
      quantity: 2,
      active: true,
    });
    expect(ruleId).toBeTruthy();
    await owner.mutation(api.inventory.adjustStock, {
      productId,
      quantityChange: 1,
      reason: "Opening count",
    });
    await owner.mutation(api.washes.setup.saveBay, {
      branchId: mainBranch,
      name: "Bay 1",
      maintenance: false,
    });
    const [bay] = await owner.query(api.washes.setup.bays, {
      branchId: mainBranch,
    });
    const cashier = await hire("Cashier", "inventory-wash-cashier@example.com");
    const attendant = await hire(
      "Car Wash Attendant",
      "inventory-wash-attendant@example.com",
    );
    const jobId = await cashier.mutation(api.washes.jobs.checkIn, {
      branchId: mainBranch,
      customer: {
        kind: "new",
        fullName: "Wash Customer",
        phone: "0712000011",
      },
      vehicle: { plate: "KDA 101A", make: "Toyota", size: "saloon" },
      serviceIds: [serviceId],
      discountCents: 0,
      attendantId: attendant.employeeId,
      bayId: bay._id,
    });

    await expect(
      attendant.mutation(api.washes.jobs.setStage, {
        jobId,
        stage: "washing",
      }),
    ).rejects.toThrow("Insufficient stock");
    const unchanged = await owner.query(api.washes.queries.get, { jobId });
    expect(unchanged?.job.stage).toBe("assigned");
    expect(
      (await owner.query(api.inventory.workspace, { branchId: mainBranch }))
        .products[0].onHand,
    ).toBe(1);

    await owner.mutation(api.inventory.adjustStock, {
      productId,
      quantityChange: 1,
      reason: "Restocked before work",
    });
    await attendant.mutation(api.washes.jobs.setStage, {
      jobId,
      stage: "washing",
    });
    await attendant.mutation(api.washes.jobs.setStage, {
      jobId,
      stage: "inspection",
    });
    await owner.mutation(api.washes.jobs.inspect, {
      jobId,
      passed: false,
      notes: "Repeat rinse",
    });
    await attendant.mutation(api.washes.jobs.setStage, {
      jobId,
      stage: "inspection",
    });
    await owner.mutation(api.washes.jobs.inspect, { jobId, passed: true });

    const workspace = await owner.query(api.inventory.workspace, {
      branchId: mainBranch,
    });
    expect(workspace.products[0].onHand).toBe(0);
    expect(
      workspace.movements.filter((movement) => movement.type === "consumption"),
    ).toHaveLength(1);
  });

  it("applies carpet stage rules once even when a carpet re-enters the stage", async () => {
    const { owner, mainBranch } = await setUpBusiness();
    const productId = await addProduct(owner, mainBranch, "CARPET-1");
    await owner.mutation(api.inventory.adjustStock, {
      productId,
      quantityChange: 5,
      reason: "Opening count",
    });
    const customerId = await owner.mutation(api.customers.mutations.create, {
      customer: {
        fullName: "Carpet Customer",
        phone: "0712000022",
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
        method: "Deep clean",
        rateCentsPerSquareMeter: 1000,
        minimumChargeCents: 1000,
        active: true,
      },
    );
    const orderId = await owner.mutation(api.carpet.orders.create, {
      branchId: mainBranch,
      customer: { kind: "existing", customerId },
      pickupLocation: "Address",
      deliveryLocation: "Address",
      pickupDate: "2026-12-27",
      expectedCompletionDate: "2026-12-30",
      chargeTransport: false,
      discountCents: 0,
      carpets: [
        {
          description: "Hall rug",
          length: 2,
          width: 3,
          unit: "m",
          pricingRuleId,
          extraIds: [],
        },
      ],
    });
    const order = await owner.query(api.carpet.queries.get, { orderId });
    const carpet = order?.carpets[0];
    if (!carpet) throw new Error("Expected registered carpet");
    await owner.mutation(api.inventory.saveConsumptionRule, {
      branchId: mainBranch,
      productId,
      workflow: "carpet",
      stageKey: "cleaning",
      quantity: 2,
      active: true,
    });

    await owner.mutation(api.carpet.workflow.move, {
      carpetId: carpet._id,
      expectedStageKey: "received",
      toStageKey: "inspection",
    });
    await owner.mutation(api.carpet.workflow.move, {
      carpetId: carpet._id,
      expectedStageKey: "inspection",
      toStageKey: "cleaning",
    });
    await owner.mutation(api.carpet.workflow.move, {
      carpetId: carpet._id,
      expectedStageKey: "cleaning",
      toStageKey: "drying",
    });
    await owner.mutation(api.carpet.workflow.move, {
      carpetId: carpet._id,
      expectedStageKey: "drying",
      toStageKey: "cleaning",
    });

    const workspace = await owner.query(api.inventory.workspace, {
      branchId: mainBranch,
    });
    expect(workspace.products[0].onHand).toBe(3);
    expect(
      workspace.movements.filter((movement) => movement.type === "consumption"),
    ).toHaveLength(1);
  });

  it("deducts linked POS stock when a draft is issued and blocks overselling", async () => {
    const { owner, mainBranch } = await setUpBusiness();
    const catalogItemId = await owner.mutation(api.billing.saveCatalogItem, {
      branchId: mainBranch,
      name: "Wash mitt",
      kind: "product",
      division: "general",
      priceCents: 1000,
      taxable: false,
      active: true,
    });
    const productId = await addProduct(owner, mainBranch, "MITT-1", {
      name: "Wash mitt stock",
      linkedCatalogItemId: catalogItemId,
    });
    await owner.mutation(api.inventory.adjustStock, {
      productId,
      quantityChange: 2,
      reason: "Opening count",
    });
    await owner.mutation(api.billing.saveSettings, {
      taxName: "VAT",
      taxRateBps: 0,
      invoicePrefix: "INV",
      receiptFooter: "Thank you",
      enabledPaymentMethods: ["cash", "mpesa", "bank", "card"],
    });
    const draftId = await owner.mutation(api.billing.createInvoice, {
      branchId: mainBranch,
      division: "general",
      customerName: "Walk-in",
      items: [{ catalogItemId, quantity: 1, discountCents: 0 }],
      payments: [],
      saveAsDraft: true,
    });
    expect(
      (await owner.query(api.inventory.workspace, { branchId: mainBranch }))
        .products[0].onHand,
    ).toBe(2);
    await owner.mutation(api.billing.issueDraft, {
      invoiceId: draftId,
      creditReason: "Customer will pay later",
    });
    expect(
      (await owner.query(api.inventory.workspace, { branchId: mainBranch }))
        .products[0].onHand,
    ).toBe(1);

    await expect(
      owner.mutation(api.billing.createInvoice, {
        branchId: mainBranch,
        division: "general",
        customerName: "Walk-in",
        items: [{ catalogItemId, quantity: 2, discountCents: 0 }],
        payments: [],
        creditReason: "Customer will pay later",
      }),
    ).rejects.toThrow("Insufficient stock");
    expect(
      (await owner.query(api.billing.listInvoices, { branchId: mainBranch }))
        .length,
    ).toBe(1);
  });

  it("keeps inventory managers inside their assigned branch", async () => {
    const { owner, mainBranch, otherBranch, hire } = await setUpBusiness();
    const manager = await hire(
      "Inventory Manager",
      "inventory-manager@example.com",
    );
    await expect(
      manager.query(api.inventory.workspace, { branchId: otherBranch }),
    ).rejects.toThrow("your own branch");
    await expect(
      manager.mutation(api.inventory.adjustStock, {
        productId: await addProduct(owner, otherBranch, "WEST-2"),
        quantityChange: 1,
        reason: "Branch isolation check",
      }),
    ).rejects.toThrow("your own branch");
    expect(
      (await manager.query(api.inventory.workspace, { branchId: mainBranch }))
        .branch._id,
    ).toBe(mainBranch);
  });
});
