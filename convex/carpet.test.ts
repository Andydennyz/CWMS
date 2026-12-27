import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { setUpBusiness } from "./test.helpers";
import { areaInSquareMeters, cleaningPriceCents } from "./shared/carpet";

async function setUpCarpets() {
  const { owner, mainBranch, otherBranch, hire } = await setUpBusiness();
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
  const ruleId = await owner.mutation(api.carpet.setup.savePricingRule, {
    branchId: mainBranch,
    category: "Wool",
    method: "Deep wash",
    rateCentsPerSquareMeter: 12_500,
    minimumChargeCents: 10_000,
    active: true,
  });
  const treatmentId = await owner.mutation(api.carpet.setup.saveExtra, {
    branchId: mainBranch,
    name: "Stain treatment",
    kind: "treatment",
    priceCents: 3_000,
    active: true,
  });
  await owner.mutation(api.carpet.setup.saveSettings, {
    branchId: mainBranch,
    transportFeeCents: 1_500,
    minimumOrderCents: 90_000,
  });
  const cashier = await hire("Cashier", "cashier@example.com");
  return {
    owner,
    cashier,
    mainBranch,
    otherBranch,
    customerId,
    ruleId,
    treatmentId,
    hire,
  };
}

function orderArgs(
  branchId: Id<"branches">,
  customerId: Id<"customers">,
  ruleId: Id<"carpetPricingRules">,
  extraIds: Id<"carpetExtras">[] = [],
) {
  return {
    branchId,
    customer: { kind: "existing" as const, customerId },
    pickupLocation: "Westlands, Nairobi",
    deliveryLocation: "Westlands, Nairobi",
    pickupDate: "2026-12-27",
    expectedCompletionDate: "2026-12-30",
    chargeTransport: true,
    discountCents: 0,
    carpets: [
      {
        description: "Living room rug",
        length: 2,
        width: 3,
        unit: "m" as const,
        pricingRuleId: ruleId,
        extraIds,
      },
    ],
  };
}

describe("carpet pricing", () => {
  it("converts feet to square metres and rounds monetary prices to cents", () => {
    const area = areaInSquareMeters(10, 10, "ft");
    expect(area).toBe(9.2903);
    expect(cleaningPriceCents(area, 10_000, 10_000)).toBe(92_903);
    expect(cleaningPriceCents(0.25, 10_000, 10_000)).toBe(10_000);
  });

  it("creates an order with unique carpet tracking and server-calculated snapshots", async () => {
    const { owner, mainBranch, customerId, ruleId, treatmentId } =
      await setUpCarpets();
    const orderId = await owner.mutation(api.carpet.orders.create, {
      ...orderArgs(mainBranch, customerId, ruleId, [treatmentId]),
      discountCents: 2_500,
      discountReason: "Loyal customer",
    });
    const result = await owner.query(api.carpet.queries.get, { orderId });
    expect(result?.order).toMatchObject({
      number: "CPO-00001",
      carpetCount: 1,
      itemsSubtotalCents: 78_000,
      minimumOrderAdjustmentCents: 12_000,
      transportFeeCents: 1_500,
      discountCents: 2_500,
      totalCents: 89_000,
      status: "registered",
    });
    expect(result?.carpets[0]).toMatchObject({
      trackingNumber: "CAR-00001",
      areaSquareMeters: 6,
      rateCentsPerSquareMeter: 12_500,
      cleaningPriceCents: 75_000,
      totalCents: 78_000,
      extras: [{ name: "Stain treatment", priceCents: 3_000 }],
    });
    expect(
      await owner.query(api.carpet.queries.find, { term: "CAR-1" }),
    ).toMatchObject({ order: { _id: orderId } });
  });

  it("keeps quoted prices after a pricing rule changes", async () => {
    const { owner, mainBranch, customerId, ruleId } = await setUpCarpets();
    const orderId = await owner.mutation(
      api.carpet.orders.create,
      orderArgs(mainBranch, customerId, ruleId),
    );
    await owner.mutation(api.carpet.setup.savePricingRule, {
      ruleId,
      branchId: mainBranch,
      category: "Wool",
      method: "Deep wash",
      rateCentsPerSquareMeter: 5_000,
      minimumChargeCents: 10_000,
      active: true,
    });
    const result = await owner.query(api.carpet.queries.get, { orderId });
    expect(result?.carpets[0]).toMatchObject({
      rateCentsPerSquareMeter: 12_500,
      cleaningPriceCents: 75_000,
    });
  });

  it("enforces branch access, configured pricing, and discount permissions", async () => {
    const { owner, cashier, mainBranch, otherBranch, customerId, ruleId } =
      await setUpCarpets();
    await expect(
      cashier.mutation(api.carpet.orders.create, {
        ...orderArgs(mainBranch, customerId, ruleId),
        discountCents: 1_000,
        discountReason: "Not approved",
      }),
    ).rejects.toThrow("cannot give carpet discounts");
    await expect(
      cashier.mutation(
        api.carpet.orders.create,
        orderArgs(otherBranch, customerId, ruleId),
      ),
    ).rejects.toThrow("your own branch");
    await expect(
      owner.mutation(api.carpet.orders.create, {
        ...orderArgs(mainBranch, customerId, ruleId),
        expectedCompletionDate: "2026-12-26",
      }),
    ).rejects.toThrow("before pickup");
  });

  it("does not grant carpet records to drivers by default", async () => {
    const { owner, mainBranch, hire } = await setUpCarpets();
    const driver = await hire("Driver", "driver@example.com");
    await expect(
      driver.query(api.carpet.setup.configuration, { branchId: mainBranch }),
    ).rejects.toThrow("does not allow");
    await expect(
      driver.query(api.carpet.queries.list, {
        paginationOpts: { numItems: 20, cursor: null },
      }),
    ).rejects.toThrow("does not allow");
    expect(
      await owner.query(api.carpet.setup.configuration, {
        branchId: mainBranch,
      }),
    ).toBeTruthy();
  });
});
