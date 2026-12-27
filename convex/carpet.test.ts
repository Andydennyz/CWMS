import { describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { setUpBusiness } from "./test.helpers";
import { areaInSquareMeters, cleaningPriceCents } from "./shared/carpet";
import { DEFAULT_CARPET_STAGES } from "./shared/carpetWorkflow";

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

  describe("carpet processing and quality", () => {
    it("records stage changes and returns failed QC carpets before passing them to Ready", async () => {
      const { owner, mainBranch, customerId, ruleId } = await setUpCarpets();
      const orderId = await owner.mutation(
        api.carpet.orders.create,
        orderArgs(mainBranch, customerId, ruleId),
      );
      const order = await owner.query(api.carpet.queries.get, { orderId });
      const carpet = order?.carpets[0];
      if (!carpet) throw new Error("carpet was not created");
      expect(carpet.stageKey).toBe("received");

      await expect(
        owner.mutation(api.carpet.workflow.move, {
          carpetId: carpet._id,
          expectedStageKey: "received",
          toStageKey: "ready",
        }),
      ).rejects.toThrow("only after it passes QC");

      let expectedStageKey = "received";
      for (const toStageKey of [
        "inspection",
        "cleaning",
        "drying",
        "finishing",
        "quality_check",
      ]) {
        await owner.mutation(api.carpet.workflow.move, {
          carpetId: carpet._id,
          expectedStageKey,
          toStageKey,
        });
        expectedStageKey = toStageKey;
      }

      const failed = await owner.mutation(api.carpet.workflow.inspect, {
        carpetId: carpet._id,
        checklist: {
          cleanliness: "pass",
          stains: "fail",
          dryness: "pass",
          odor: "not_applicable",
          edges: "pass",
        },
        note: "Stain remains",
        returnToStageKey: "cleaning",
      });
      expect(failed).toMatchObject({ result: "failed", key: "cleaning" });

      await owner.mutation(api.carpet.workflow.move, {
        carpetId: carpet._id,
        expectedStageKey: "cleaning",
        toStageKey: "quality_check",
      });
      const passed = await owner.mutation(api.carpet.workflow.inspect, {
        carpetId: carpet._id,
        checklist: {
          cleanliness: "pass",
          stains: "pass",
          dryness: "pass",
          odor: "pass",
          edges: "pass",
        },
      });
      expect(passed).toMatchObject({ result: "passed", key: "ready" });

      const result = await owner.query(api.carpet.workflow.history, {
        carpetId: carpet._id,
      });
      expect(
        result?.inspections.map((inspection) => inspection.result),
      ).toEqual(["passed", "failed"]);
      expect(result?.stageHistory[0]).toMatchObject({
        fromStageKey: "quality_check",
        toStageKey: "ready",
        changedByName: "Olive Owner",
      });
    });

    it("protects in-use stages from removal and limits workflow changes by role", async () => {
      const { owner, cashier, mainBranch, customerId, ruleId, hire } =
        await setUpCarpets();
      const technician = await hire(
        "Carpet Cleaning Technician",
        "technician@example.com",
      );
      const orderId = await owner.mutation(
        api.carpet.orders.create,
        orderArgs(mainBranch, customerId, ruleId),
      );
      const order = await owner.query(api.carpet.queries.get, { orderId });
      const carpet = order?.carpets[0];
      if (!carpet) throw new Error("carpet was not created");

      await expect(
        cashier.mutation(api.carpet.workflow.move, {
          carpetId: carpet._id,
          toStageKey: "inspection",
        }),
      ).rejects.toThrow("does not allow");
      await expect(
        technician.mutation(api.carpet.workflow.saveStages, {
          branchId: mainBranch,
          stages: [...DEFAULT_CARPET_STAGES],
        }),
      ).rejects.toThrow("does not allow");

      const customStages = [
        ...DEFAULT_CARPET_STAGES.slice(0, -2),
        { key: "spot_treatment", name: "Spot Treatment" },
        ...DEFAULT_CARPET_STAGES.slice(-2),
      ];
      await owner.mutation(api.carpet.workflow.saveStages, {
        branchId: mainBranch,
        stages: customStages,
      });
      await owner.mutation(api.carpet.workflow.move, {
        carpetId: carpet._id,
        expectedStageKey: "received",
        toStageKey: "spot_treatment",
      });
      await expect(
        owner.mutation(api.carpet.workflow.saveStages, {
          branchId: mainBranch,
          stages: [...DEFAULT_CARPET_STAGES],
        }),
      ).rejects.toThrow("before removing that stage");
    });
  });

  describe("carpet quote approval", () => {
    it("does not disclose quote details after a link expires", async () => {
      const { owner, mainBranch, customerId, ruleId } = await setUpCarpets();
      const orderId = await owner.mutation(
        api.carpet.orders.create,
        orderArgs(mainBranch, customerId, ruleId),
      );
      const link = await owner.mutation(api.carpet.quotes.issueLink, {
        orderId,
      });
      const expiredTime = link.expiresAt + 1;
      const now = vi.spyOn(Date, "now").mockReturnValue(expiredTime);
      try {
        expect(
          await owner.query(api.carpet.quotes.getPublic, { token: link.token }),
        ).toBeNull();
      } finally {
        now.mockRestore();
      }
    });

    it("issues hashed expiring approval links and permits one customer response", async () => {
      const { owner, mainBranch, customerId, ruleId } = await setUpCarpets();
      const orderId = await owner.mutation(
        api.carpet.orders.create,
        orderArgs(mainBranch, customerId, ruleId),
      );
      const first = await owner.mutation(api.carpet.quotes.issueLink, {
        orderId,
      });
      expect(first.token).toMatch(/^[a-f0-9]{64}$/);
      expect(first.expiresAt).toBeGreaterThan(Date.now());

      const second = await owner.mutation(api.carpet.quotes.issueLink, {
        orderId,
      });
      expect(
        await owner.query(api.carpet.quotes.getPublic, { token: first.token }),
      ).toBeNull();
      const quote = await owner.query(api.carpet.quotes.getPublic, {
        token: second.token,
      });
      expect(quote).toMatchObject({
        number: "CPO-00001",
        quoteStatus: "pending",
        totalCents: 91_500,
        currency: "KES",
      });
      expect(quote).not.toHaveProperty("quoteTokenHash");

      await owner.mutation(api.carpet.quotes.respondPublic, {
        token: second.token,
        decision: "approved",
      });
      expect(
        (
          await owner.query(api.carpet.quotes.getPublic, {
            token: second.token,
          })
        )?.quoteStatus,
      ).toBe("approved");
      await expect(
        owner.mutation(api.carpet.quotes.respondPublic, {
          token: second.token,
          decision: "declined",
        }),
      ).rejects.toThrow("already been used");
    });

    it("requires the inspection permission to create photo upload authorization", async () => {
      const { owner, cashier, mainBranch, customerId, ruleId, hire } =
        await setUpCarpets();
      const technician = await hire(
        "Carpet Cleaning Technician",
        "photo-technician@example.com",
      );
      const orderId = await owner.mutation(
        api.carpet.orders.create,
        orderArgs(mainBranch, customerId, ruleId),
      );
      const order = await owner.query(api.carpet.queries.get, { orderId });
      const carpet = order?.carpets[0];
      if (!carpet) throw new Error("carpet was not created");
      await expect(
        cashier.mutation(api.carpet.photos.generateUploadUrl, {
          carpetId: carpet._id,
        }),
      ).rejects.toThrow("does not allow");
      const upload = await technician.mutation(
        api.carpet.photos.generateUploadUrl,
        { carpetId: carpet._id },
      );
      expect(upload.uploadUrl).toContain("http");
      expect(upload.uploadTicketId).toBeTruthy();
    });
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
