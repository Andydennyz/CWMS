import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { setUpBusiness } from "./test.helpers";
import { businessDay } from "./shared/time";

async function setUpWash() {
  const business = await setUpBusiness();
  const { owner, mainBranch, hire } = business;
  const serviceId = await owner.mutation(api.washes.setup.saveService, {
    name: "Full wash",
    kind: "service",
    pricing: "by_size",
    sizePrices: { saloon: 50_000, suv: 70_000 },
    durationMinutes: 30,
    includes: [],
    commissionType: "percent",
    commissionValue: 1000,
    active: true,
  });
  await owner.mutation(api.washes.setup.saveBay, {
    branchId: mainBranch,
    name: "Bay 1",
    maintenance: false,
  });
  const [bay] = await owner.query(api.washes.setup.bays, { branchId: mainBranch });
  const attendant = await hire("Car Wash Attendant", "wash@example.com");
  const cashier = await hire("Cashier", "cash@example.com");

  const checkIn = (plate: string, extra: { bayId?: Id<"washBays">; phone?: string } = {}) =>
    cashier.mutation(api.washes.jobs.checkIn, {
      branchId: mainBranch,
      customer: { kind: "new", fullName: "Peter Otieno", phone: extra.phone ?? "0712000001" },
      vehicle: { plate, make: "Toyota", size: "saloon" },
      serviceIds: [serviceId],
      discountCents: 0,
      attendantId: attendant.employeeId,
      bayId: extra.bayId,
    });

  /** Takes a job with a bay through washing to a passed inspection. */
  const finish = async (jobId: Id<"washJobs">) => {
    await attendant.mutation(api.washes.jobs.setStage, { jobId, stage: "washing" });
    await attendant.mutation(api.washes.jobs.setStage, { jobId, stage: "inspection" });
    await owner.mutation(api.washes.jobs.inspect, { jobId, passed: true });
  };

  return { ...business, serviceId, bay, attendant, cashier, checkIn, finish };
}

const today = () => businessDay(new Date());

describe("car wash", () => {
  it("runs a job from check-in to release with the right money and commission", async () => {
    const { owner, cashier, bay, mainBranch, checkIn, finish } = await setUpWash();
    await owner.mutation(api.washes.setup.saveSettings, {
      ...(await owner.query(api.washes.setup.settings, {})),
      commission: { mode: "per_service", percentBps: 0, perVehicleCents: 0 },
    });
    const jobId = await checkIn("KDA 123A", { bayId: bay._id });
    await finish(jobId);
    await cashier.mutation(api.payments.record, { jobId, amountCents: 20_000, method: "cash" });
    await cashier.mutation(api.payments.record, {
      jobId,
      amountCents: 30_000,
      method: "mpesa",
      reference: "qgh7xk2p9l",
    });
    await cashier.mutation(api.washes.jobs.release, { jobId, collectedByName: "Peter", rating: 5 });

    const data = await owner.query(api.washes.queries.get, { jobId });
    expect(data?.job).toMatchObject({ status: "collected", paymentStatus: "paid", paidCents: 50_000 });
    const dashboard = await owner.query(api.dashboard.overview, { from: today(), to: today() });
    expect(dashboard.wash).toMatchObject({ revenueCents: 50_000, checkedIn: 1, completed: 1, owingCents: 0 });
    const performance = await owner.query(api.washes.queries.performance, {
      branchId: mainBranch,
      from: today(),
      to: today(),
    });
    expect(performance.rows[0]).toMatchObject({ jobs: 1, commissionCents: 5_000 });
    const [freed] = await owner.query(api.washes.setup.bays, { branchId: mainBranch });
    expect(freed.occupied).toBe(false);
  });

  it("never gives one bay to two vehicles", async () => {
    const { bay, checkIn } = await setUpWash();
    await checkIn("KDA 111A", { bayId: bay._id });
    await expect(checkIn("KDB 222B", { bayId: bay._id, phone: "0712000002" })).rejects.toThrow(
      "already occupied",
    );
  });

  it("refuses a second open job for the same vehicle", async () => {
    const { checkIn } = await setUpWash();
    await checkIn("KDA 111A");
    await expect(checkIn("kda111a", { phone: "0712000002" })).rejects.toThrow("already in the queue");
  });

  it("holds the vehicle until inspection passes and it is paid or on approved credit", async () => {
    const { owner, cashier, bay, checkIn, finish } = await setUpWash();
    const jobId = await checkIn("KDA 123A", { bayId: bay._id });
    const release = () =>
      cashier.mutation(api.washes.jobs.release, { jobId, collectedByName: "Peter" });

    await expect(release()).rejects.toThrow("inspection");
    await expect(
      cashier.mutation(api.washes.jobs.setStage, { jobId, stage: "ready" }),
    ).rejects.toThrow("inspection must pass");
    await finish(jobId);
    await expect(release()).rejects.toThrow("Take payment");
    await expect(
      cashier.mutation(api.washes.jobs.approveCredit, { jobId, reason: "Friend" }),
    ).rejects.toThrow("does not allow");

    await owner.mutation(api.washes.jobs.approveCredit, { jobId, reason: "Fleet account" });
    await release();
    const owed = await owner.query(api.dashboard.overview, { from: today(), to: today() });
    expect(owed.wash.owingCents).toBe(50_000);

    await cashier.mutation(api.payments.record, { jobId, amountCents: 50_000, method: "cash" });
    const settled = await owner.query(api.dashboard.overview, { from: today(), to: today() });
    expect(settled.wash.owingCents).toBe(0);
  });

  it("blocks overpayment, reused M-Pesa codes and cashier reversals", async () => {
    const { owner, cashier, checkIn } = await setUpWash();
    const first = await checkIn("KDA 111A");
    const second = await checkIn("KDB 222B", { phone: "0712000002" });
    await expect(
      cashier.mutation(api.payments.record, { jobId: first, amountCents: 50_001, method: "cash" }),
    ).rejects.toThrow("more than the balance");
    const mpesa = { amountCents: 10_000, method: "mpesa" as const, reference: "QGH7XK2P9L" };
    await cashier.mutation(api.payments.record, { jobId: first, ...mpesa });
    await expect(cashier.mutation(api.payments.record, { jobId: second, ...mpesa })).rejects.toThrow(
      "already recorded",
    );

    const paid = await owner.query(api.washes.queries.get, { jobId: first });
    const paymentId = paid!.payments[0]._id;
    await expect(
      cashier.mutation(api.payments.reverse, { paymentId, reason: "Oops" }),
    ).rejects.toThrow("does not allow");
    await expect(
      owner.mutation(api.washes.jobs.cancel, { jobId: first, reason: "Left" }),
    ).rejects.toThrow("Reverse the payments");

    await owner.mutation(api.payments.reverse, { paymentId, reason: "Wrong job" });
    const after = await owner.query(api.washes.queries.get, { jobId: first });
    expect(after?.job.paidCents).toBe(0);
    expect(after?.payments[0].status).toBe("reversed");
    const dashboard = await owner.query(api.dashboard.overview, { from: today(), to: today() });
    expect(dashboard.wash.revenueCents).toBe(0);
  });

  it("limits attendants to their own jobs and staff to their own branch", async () => {
    const { hire, otherBranch, checkIn } = await setUpWash();
    const jobId = await checkIn("KDA 111A");
    const colleague = await hire("Car Wash Attendant", "other@example.com");
    await expect(
      colleague.mutation(api.washes.jobs.setStage, { jobId, stage: "washing" }),
    ).rejects.toThrow("your own jobs");

    const outsider = await hire("Cashier", "west@example.com", otherBranch);
    await expect(outsider.query(api.washes.queries.get, { jobId })).rejects.toThrow("your own branch");
    await expect(
      outsider.mutation(api.payments.record, { jobId, amountCents: 100, method: "cash" }),
    ).rejects.toThrow("your own branch");
  });
});
