import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { setUpBusiness } from "./test.helpers";

async function createCarpetOrder(
  owner: Awaited<ReturnType<typeof setUpBusiness>>["owner"],
  branchId: Awaited<ReturnType<typeof setUpBusiness>>["mainBranch"],
  consent: boolean,
) {
  const customerId = await owner.mutation(api.customers.mutations.create, {
    customer: {
      fullName: consent ? "Consented Customer" : "No Consent Customer",
      phone: consent ? "0712000081" : "0712000082",
      category: "individual",
      preferredChannel: "sms",
      messageConsent: consent,
      status: "active",
      branchId,
    },
  });
  const pricingRuleId = await owner.mutation(api.carpet.setup.savePricingRule, {
    branchId,
    category: consent ? "Wool" : "Cotton",
    method: "Deep wash",
    rateCentsPerSquareMeter: 12_500,
    minimumChargeCents: 10_000,
    active: true,
  });
  const orderId = await owner.mutation(api.carpet.orders.create, {
    branchId,
    customer: { kind: "existing", customerId },
    pickupLocation: "Westlands, Nairobi",
    deliveryLocation: "Westlands, Nairobi",
    pickupDate: "2026-12-27",
    expectedCompletionDate: "2026-12-30",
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
  const order = await owner.query(api.carpet.queries.get, { orderId });
  const carpet = order?.carpets[0];
  if (!carpet) throw new Error("Expected the carpet order to be created");
  return { customerId, carpetId: carpet._id };
}

describe("notifications", () => {
  it("queues a carpet stage update only for opted-in customers", async () => {
    const { owner, mainBranch } = await setUpBusiness();
    const optedIn = await createCarpetOrder(owner, mainBranch, true);
    const noConsent = await createCarpetOrder(owner, mainBranch, false);

    await owner.mutation(api.carpet.workflow.move, {
      carpetId: optedIn.carpetId,
      expectedStageKey: "received",
      toStageKey: "inspection",
    });
    await owner.mutation(api.carpet.workflow.move, {
      carpetId: noConsent.carpetId,
      expectedStageKey: "received",
      toStageKey: "inspection",
    });

    const workspace = await owner.query(api.notifications.workspace, {
      branchId: mainBranch,
    });
    expect(workspace.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          customerId: optedIn.customerId,
          channel: "sms",
          eventKey: "carpet_stage",
          status: "queued",
          body: expect.stringContaining("Inspection"),
        }),
        expect.objectContaining({
          customerId: noConsent.customerId,
          channel: "sms",
          eventKey: "carpet_stage",
          status: "skipped",
          lastError: expect.stringContaining("no recorded opt-in"),
        }),
      ]),
    );
  });

  it("rejects manual sends when the customer has not opted in", async () => {
    const { owner, mainBranch } = await setUpBusiness();
    const { customerId } = await createCarpetOrder(owner, mainBranch, false);

    await expect(
      owner.mutation(api.notifications.sendMessage, {
        branchId: mainBranch,
        customerId,
        channel: "sms",
        body: "Your order is ready.",
      }),
    ).rejects.toThrow("must opt in");
  });

  it("requeues a retryable failure and enforces the attempt limit", async () => {
    const { t, owner, mainBranch } = await setUpBusiness();
    const customerId = await owner.mutation(api.customers.mutations.create, {
      customer: {
        fullName: "Retry Customer",
        phone: "0712000083",
        category: "individual",
        preferredChannel: "sms",
        status: "active",
        branchId: mainBranch,
      },
    });
    const message = {
      branchId: mainBranch,
      customerId,
      recipientName: "Retry Customer",
      recipientAddress: "+254712000083",
      channel: "sms" as const,
      eventKey: "manual" as const,
      body: "Your order is ready.",
      status: "failed" as const,
      attemptCount: 1,
      attempts: [],
      retryable: true,
      createdAt: new Date().toISOString(),
      createdByName: "Test",
    };
    const retryableId = await t.run((ctx) =>
      ctx.db.insert("notificationMessages", message),
    );
    const exhaustedId = await t.run((ctx) =>
      ctx.db.insert("notificationMessages", {
        ...message,
        attemptCount: 3,
      }),
    );

    await owner.mutation(api.notifications.retryMessage, {
      messageId: retryableId,
    });
    await expect(
      owner.mutation(api.notifications.retryMessage, {
        messageId: exhaustedId,
      }),
    ).rejects.toThrow("cannot be retried");

    const workspace = await owner.query(api.notifications.workspace, {
      branchId: mainBranch,
    });
    expect(workspace.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          _id: retryableId,
          status: "queued",
          attemptCount: 1,
          retryable: false,
        }),
      ]),
    );
  });
});
