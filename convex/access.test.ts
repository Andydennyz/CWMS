import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { setUpBusiness, signIn } from "./test.helpers";

const PAGE = { numItems: 20, cursor: null };

function customer(branchId: Id<"branches">, phone = "0712345678") {
  return {
    fullName: "Jane Wanjiru",
    phone,
    category: "individual" as const,
    preferredChannel: "sms" as const,
    status: "active" as const,
    branchId,
  };
}

describe("access control", () => {
  it("allows business setup only once", async () => {
    const { t } = await setUpBusiness();
    const intruder = await signIn(t, "intruder@example.com");
    await expect(
      intruder.mutation(api.session.setup, {
        businessName: "Mine now",
        ownerName: "X",
        branchName: "X",
        branchCode: "X",
      }),
    ).rejects.toThrow("already set up");
    await expect(
      intruder.query(api.customers.queries.list, { paginationOpts: PAGE, sort: "newest" }),
    ).rejects.toThrow("do not have access");
  });

  it("never lets an unverified email claim an invitation", async () => {
    const { t, owner, mainBranch, roleId } = await setUpBusiness();
    await owner.mutation(api.staff.employees.create, {
      employee: {
        fullName: "Cash",
        email: "cash@example.com",
        roleId: roleId("Cashier"),
        branchId: mainBranch,
        status: "active",
      },
    });
    const impostor = await signIn(t, "cash@example.com", false);
    await expect(impostor.mutation(api.session.acceptInvite, {})).rejects.toThrow(
      "No invitation",
    );
  });

  it("blocks a driver from customers, dashboard and audit log", async () => {
    const { hire } = await setUpBusiness();
    const driver = await hire("Driver", "driver@example.com");
    await expect(
      driver.query(api.customers.queries.list, { paginationOpts: PAGE, sort: "newest" }),
    ).rejects.toThrow("does not allow");
    await expect(
      driver.query(api.dashboard.overview, { from: "2026-12-01", to: "2026-12-26" }),
    ).rejects.toThrow("does not allow");
    await expect(
      driver.query(api.admin.audit.list, { paginationOpts: PAGE }),
    ).rejects.toThrow("does not allow");
  });

  it("keeps a branch manager inside their own branch", async () => {
    const { hire, otherBranch } = await setUpBusiness();
    const manager = await hire("Branch Manager", "bm@example.com");
    await expect(
      manager.query(api.dashboard.overview, {
        branchId: otherBranch,
        from: "2026-12-01",
        to: "2026-12-26",
      }),
    ).rejects.toThrow("your own branch");
    await expect(
      manager.query(api.staff.employees.list, { paginationOpts: PAGE, branchId: otherBranch }),
    ).rejects.toThrow("your own branch");
  });

  it("stops a manager from granting more access than they hold", async () => {
    const { hire, mainBranch, roleId } = await setUpBusiness();
    const manager = await hire("Branch Manager", "bm@example.com");
    await expect(
      manager.mutation(api.staff.employees.create, {
        employee: {
          fullName: "Puppet",
          email: "puppet@example.com",
          roleId: roleId("Super Administrator"),
          branchId: mainBranch,
          status: "active",
        },
      }),
    ).rejects.toThrow("more access");
  });

  it("removes access as soon as an employee is suspended", async () => {
    const { owner, hire, mainBranch, roleId } = await setUpBusiness();
    const cashier = await hire("Cashier", "cash@example.com");
    const staff = await owner.query(api.staff.employees.list, { paginationOpts: PAGE });
    const record = staff.page.find((e) => e.email === "cash@example.com");
    if (!record) throw new Error("missing employee");
    await owner.mutation(api.staff.employees.update, {
      employeeId: record._id,
      employee: {
        fullName: record.fullName,
        email: record.email,
        roleId: roleId("Cashier"),
        branchId: mainBranch,
        status: "suspended",
      },
    });
    await expect(
      cashier.query(api.customers.queries.search, { term: "Jane" }),
    ).rejects.toThrow("do not have access");
  });
});

describe("customers", () => {
  it("rejects the same phone number written another way", async () => {
    const { owner, mainBranch } = await setUpBusiness();
    await owner.mutation(api.customers.mutations.create, { customer: customer(mainBranch) });
    await expect(
      owner.mutation(api.customers.mutations.create, {
        customer: customer(mainBranch, "+254 712 345 678"),
      }),
    ).rejects.toThrow("belongs to Jane Wanjiru");
  });

  it("moves dashboard totals when a customer changes branch and category", async () => {
    const { owner, mainBranch, otherBranch } = await setUpBusiness();
    const customerId = await owner.mutation(api.customers.mutations.create, {
      customer: customer(mainBranch),
    });
    await owner.mutation(api.customers.mutations.update, {
      customerId,
      customer: { ...customer(otherBranch), category: "vip" },
    });
    const range = { from: "2020-01-01", to: "2020-01-02" };
    const main = await owner.query(api.dashboard.overview, { ...range, branchId: mainBranch });
    const other = await owner.query(api.dashboard.overview, { ...range, branchId: otherBranch });
    const all = await owner.query(api.dashboard.overview, range);
    expect([main.totalCustomers, other.totalCustomers, all.totalCustomers]).toEqual([0, 1, 1]);
    expect(other.categories.find((c) => c.category === "vip")?.count).toBe(1);
  });

  it("finds a customer by local phone prefix and by customer ID", async () => {
    const { owner, mainBranch } = await setUpBusiness();
    await owner.mutation(api.customers.mutations.create, { customer: customer(mainBranch) });
    const byPhone = await owner.query(api.customers.queries.search, { term: "0712" });
    const byNumber = await owner.query(api.customers.queries.search, { term: "cus-1" });
    expect(byPhone.map((c) => c.fullName)).toEqual(["Jane Wanjiru"]);
    expect(byNumber.map((c) => c.number)).toEqual(["CUS-00001"]);
  });
});
