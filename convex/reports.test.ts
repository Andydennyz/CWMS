import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { addDays, businessDay } from "./shared/time";
import { setUpBusiness } from "./test.helpers";

describe("reports", () => {
  it("reports repeat customer activity and stock movements within the selected branch and range", async () => {
    const { owner, mainBranch, otherBranch, hire } = await setUpBusiness();
    const today = businessDay(new Date());
    const serviceId = await owner.mutation(api.washes.setup.saveService, {
      name: "Exterior wash",
      kind: "service",
      pricing: "fixed",
      priceCents: 1_000,
      durationMinutes: 20,
      includes: [],
      commissionType: "none",
      commissionValue: 0,
      active: true,
    });
    const firstJobId = await owner.mutation(api.washes.jobs.checkIn, {
      branchId: mainBranch,
      customer: {
        kind: "new",
        fullName: "Report Customer",
        phone: "0712000042",
      },
      vehicle: { plate: "KDA 042A", make: "Toyota", size: "saloon" },
      serviceIds: [serviceId],
      discountCents: 0,
    });
    const firstJob = await owner.query(api.washes.queries.get, {
      jobId: firstJobId,
    });
    if (!firstJob) throw new Error("expected first wash job");
    await owner.mutation(api.washes.jobs.checkIn, {
      branchId: mainBranch,
      customer: { kind: "existing", customerId: firstJob.job.customerId },
      vehicle: { plate: "KDA 042B", make: "Toyota", size: "saloon" },
      serviceIds: [serviceId],
      discountCents: 0,
    });
    await owner.mutation(api.washes.jobs.checkIn, {
      branchId: otherBranch,
      customer: {
        kind: "new",
        fullName: "Other Branch Customer",
        phone: "0712000043",
      },
      vehicle: { plate: "KDB 043A", make: "Honda", size: "saloon" },
      serviceIds: [serviceId],
      discountCents: 0,
    });

    const productId = await owner.mutation(api.inventory.saveProduct, {
      branchId: mainBranch,
      name: "Report shampoo",
      sku: "REPORT-SHAMPOO",
      unit: "litre",
      reorderLevel: 1,
      active: true,
    });
    await owner.mutation(api.inventory.adjustStock, {
      productId,
      quantityChange: 2,
      reason: "Opening count",
    });

    const report = await owner.query(api.reports.workspace, {
      branchId: mainBranch,
      from: today,
      to: today,
    });
    expect(report.throughput.arrived).toBe(2);
    expect(report.retention).toMatchObject({
      activeCustomers: 1,
      repeatCustomers: 1,
      repeatRatePercent: 100,
      newCustomers: 1,
    });
    expect(report.stock).toContainEqual(
      expect.objectContaining({
        productName: "Report shampoo",
        type: "adjustment",
        movements: 1,
        quantityChange: 2,
      }),
    );
    const otherBranchReport = await owner.query(api.reports.workspace, {
      branchId: otherBranch,
      from: today,
      to: today,
    });
    expect(otherBranchReport.throughput.arrived).toBe(1);
    expect(otherBranchReport.retention.activeCustomers).toBe(1);

    const previousDay = await owner.query(api.reports.workspace, {
      branchId: mainBranch,
      from: addDays(today, -1),
      to: addDays(today, -1),
    });
    expect(previousDay.throughput.arrived).toBe(0);
    expect(previousDay.retention.activeCustomers).toBe(0);
    expect(previousDay.stock).toHaveLength(0);

    const cashier = await hire("Cashier", "reports-cashier@example.com");
    await expect(
      cashier.query(api.reports.workspace, {
        branchId: mainBranch,
        from: today,
        to: today,
      }),
    ).rejects.toThrow("does not allow");
  });

  it("rejects report ranges longer than one year", async () => {
    const { owner, mainBranch } = await setUpBusiness();
    const today = businessDay(new Date());
    await expect(
      owner.query(api.reports.workspace, {
        branchId: mainBranch,
        from: addDays(today, -366),
        to: today,
      }),
    ).rejects.toThrow("one year or less");
  });
});
