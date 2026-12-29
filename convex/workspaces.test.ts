import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { setUpBusiness } from "./test.helpers";

describe("workspace foundation", () => {
  it("creates and links the first workspace during business setup", async () => {
    const { owner, t } = await setUpBusiness();
    const session = await owner.query(api.session.get, {});
    if (session.status !== "active") throw new Error("setup did not activate");

    const linkedWorkspaceIds = await t.run(async (ctx) => {
      const business = await ctx.db.query("businessSettings").first();
      const branch = await ctx.db.get("branches", session.branches[0]._id);
      const employee = await ctx.db.get("employees", session.employee._id);
      const role = employee ? await ctx.db.get("roles", employee.roleId) : null;
      const workspace = employee?.workspaceId
        ? await ctx.db.get("workspaces", employee.workspaceId)
        : null;
      return {
        workspaceIds: [
          business?.workspaceId,
          branch?.workspaceId,
          employee?.workspaceId,
          role?.workspaceId,
        ],
        workspace,
      };
    });

    expect(linkedWorkspaceIds.workspaceIds[0]).toBeDefined();
    expect(new Set(linkedWorkspaceIds.workspaceIds).size).toBe(1);
    const workspace = linkedWorkspaceIds.workspace;
    expect(workspace?.subscriptionStatus).toBe("trial");
    if (!workspace?.trialStartedAt || !workspace.trialEndsAt) {
      throw new Error("new workspace has no trial dates");
    }
    expect(workspace.trialEndsAt).toBe(
      workspace.trialStartedAt + 14 * 24 * 60 * 60 * 1000,
    );
  });

  it("backfills legacy core records into one workspace and is repeatable", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      const branchId = await ctx.db.insert("branches", {
        name: "Legacy Main",
        code: "LM",
        active: true,
      });
      const roleId = await ctx.db.insert("roles", {
        key: "super_admin",
        name: "Super Administrator",
        fullAccess: true,
        system: true,
        permissions: [],
      });
      await ctx.db.insert("employees", {
        number: "EMP-00001",
        fullName: "Legacy Owner",
        roleId,
        branchId,
        status: "active",
      });
      await ctx.db.insert("businessSettings", {
        name: "Legacy Wash",
        currency: "KES",
        departments: [],
      });
      const customerId = await ctx.db.insert("customers", {
        number: "CUS-LEGACY",
        fullName: "Legacy Carpet Customer",
        sortName: "legacy carpet customer",
        phone: "0712345678",
        phoneNormalized: "254712345678",
        category: "individual",
        preferredChannel: "sms",
        status: "active",
        branchId,
        registeredAt: new Date().toISOString(),
      });
      await ctx.db.insert("carpetOrders", {
        number: "CPO-LEGACY",
        branchId,
        customerId,
        customerName: "Legacy Carpet Customer",
        customerPhone: "0712345678",
        pickupLocation: "Legacy pickup",
        deliveryLocation: "Legacy delivery",
        pickupDate: "2026-12-28",
        expectedCompletionDate: "2026-12-29",
        carpetCount: 0,
        itemsSubtotalCents: 0,
        minimumOrderAdjustmentCents: 0,
        transportFeeCents: 0,
        discountCents: 0,
        totalCents: 0,
        paidCents: 0,
        status: "registered",
        createdAt: new Date().toISOString(),
        createdByName: "Legacy Owner",
      });
      await ctx.db.insert("counters", { key: "sequence:EMP", value: 1 });
      await ctx.db.insert("dailyStats", {
        metric: "newCustomers",
        scope: "all",
        day: "2026-12-28",
        value: 1,
      });
    });

    const result = await t.mutation(
      internal.migrations.migrateInitialWorkspaceCore,
      {},
    );
    expect(result.complete).toBe(true);
    expect(result.workspaceId).toBeDefined();

    const linkedIds = await t.run(async (ctx) => {
      const business = await ctx.db.query("businessSettings").first();
      const branch = await ctx.db.query("branches").first();
      const role = await ctx.db.query("roles").first();
      const employee = await ctx.db.query("employees").first();
      const counter = await ctx.db.query("counters").first();
      const stat = await ctx.db.query("dailyStats").first();
      const carpetOrder = await ctx.db.query("carpetOrders").first();
      return [
        business?.workspaceId,
        branch?.workspaceId,
        role?.workspaceId,
        employee?.workspaceId,
        counter?.workspaceId,
        stat?.workspaceId,
        carpetOrder?.workspaceId,
      ];
    });
    expect(new Set(linkedIds)).toEqual(new Set([result.workspaceId]));

    const secondRun = await t.mutation(
      internal.migrations.migrateInitialWorkspaceCore,
      {},
    );
    expect(secondRun.workspaceId).toBe(result.workspaceId);
    expect(secondRun.complete).toBe(true);
    expect(Object.values(secondRun.updated).every((count) => count === 0)).toBe(
      true,
    );
  });

  it("backfills subscription trials from the existing workspace creation date", async () => {
    const t = convexTest(schema, modules);
    const createdAt = new Date(
      Date.now() - 13 * 24 * 60 * 60 * 1000,
    ).toISOString();
    const workspaceId = await t.run(async (ctx) =>
      ctx.db.insert("workspaces", {
        name: "Existing Workspace",
        slug: "existing-workspace",
        status: "active",
        createdAt,
        updatedAt: createdAt,
      }),
    );

    const result = await t.mutation(
      internal.subscriptions.migrateWorkspaceTrials,
      {},
    );
    const workspace = await t.run((ctx) =>
      ctx.db.get("workspaces", workspaceId),
    );
    expect(result).toMatchObject({ updated: 1, complete: true });
    expect(workspace?.trialStartedAt).toBe(Date.parse(createdAt));
    expect(workspace?.trialEndsAt).toBe(
      Date.parse(createdAt) + 14 * 24 * 60 * 60 * 1000,
    );
  });

  it("blocks staff access after their workspace is suspended", async () => {
    const { owner, t } = await setUpBusiness();
    const session = await owner.query(api.session.get, {});
    if (session.status !== "active" || !session.employee.workspaceId) {
      throw new Error("setup did not create an active workspace");
    }

    const workspaceId = session.employee.workspaceId;
    await t.run(async (ctx) => {
      await ctx.db.patch("workspaces", workspaceId, {
        status: "suspended",
      });
    });

    await expect(
      owner.query(api.customers.queries.search, { term: "any" }),
    ).rejects.toThrow("workspace is suspended");
  });

  it("expires trial access server-side and reports a renewal gate", async () => {
    const { owner, t } = await setUpBusiness();
    const session = await owner.query(api.session.get, {});
    if (session.status !== "active" || !session.employee.workspaceId) {
      throw new Error("setup did not create an active workspace");
    }
    const workspaceId = session.employee.workspaceId;
    const expiredAt = Date.now() - 1;
    await t.run(async (ctx) => {
      await ctx.db.patch("workspaces", workspaceId, {
        trialStartedAt: expiredAt - 14 * 24 * 60 * 60 * 1000,
        trialEndsAt: expiredAt,
        subscriptionStatus: "trial",
      });
    });

    await t.mutation(internal.subscriptions.expireWorkspace, {
      workspaceId,
      expectedExpiryAt: expiredAt,
    });
    const expiredSession = await owner.query(api.session.get, {});
    expect(expiredSession).toMatchObject({
      status: "subscription_expired",
      canRenew: true,
    });
    await expect(
      owner.query(api.customers.queries.search, { term: "any" }),
    ).rejects.toThrow("subscription has expired");
  });

  it("rejects foreign-workspace branch IDs even for all-branch staff", async () => {
    const { owner, t } = await setUpBusiness();
    const foreign = await t.run(async (ctx) => {
      const workspaceId = await ctx.db.insert("workspaces", {
        name: "Other Business",
        slug: "other-business",
        status: "active",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      const branchId = await ctx.db.insert("branches", {
        workspaceId,
        name: "Other Main",
        code: "OM",
        active: true,
      });
      const roleId = await ctx.db.insert("roles", {
        workspaceId,
        key: "foreign_role",
        name: "Foreign Role",
        fullAccess: false,
        system: false,
        permissions: [],
      });
      await ctx.db.insert("employees", {
        workspaceId,
        number: "EMP-OTHER",
        fullName: "Foreign Employee",
        roleId,
        branchId,
        status: "active",
      });
      return { branchId, roleId };
    });

    await expect(
      owner.query(api.washes.setup.bays, { branchId: foreign.branchId }),
    ).rejects.toThrow("does not belong to your workspace");
    await expect(
      owner.mutation(api.admin.branches.save, {
        branchId: foreign.branchId,
        name: "Hijacked",
        code: "HJK",
        active: true,
      }),
    ).rejects.toThrow("does not belong to your workspace");

    const roles = await owner.query(api.staff.roles.list, {});
    expect(roles.some((role) => role._id === foreign.roleId)).toBe(false);
    const employees = await owner.query(api.staff.employees.list, {
      paginationOpts: { numItems: 20, cursor: null },
    });
    expect(
      employees.page.some((employee) => employee.branchId === foreign.branchId),
    ).toBe(false);
    const branches = await owner.query(api.admin.branches.list, {});
    expect(branches.some((branch) => branch._id === foreign.branchId)).toBe(
      false,
    );
  });

  it("isolates customer search, detail, export and mutations by workspace", async () => {
    const { owner, t } = await setUpBusiness();
    const session = await owner.query(api.session.get, {});
    if (
      session.status !== "active" ||
      !session.employee.workspaceId ||
      !session.employee.branchId
    ) {
      throw new Error("setup did not create an active workspace");
    }

    const ownCustomerId = await owner.mutation(api.customers.mutations.create, {
      customer: {
        fullName: "Local Customer",
        phone: "+254 711 111 111",
        category: "individual",
        preferredChannel: "sms",
        status: "active",
        branchId: session.employee.branchId,
      },
    });
    const foreignCustomerId = await t.run(async (ctx) => {
      const workspaceId = await ctx.db.insert("workspaces", {
        name: "Customer Tenant",
        slug: "customer-tenant",
        status: "active",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      const branchId = await ctx.db.insert("branches", {
        workspaceId,
        name: "Customer Branch",
        code: "CB",
        active: true,
      });
      return await ctx.db.insert("customers", {
        workspaceId,
        number: "CUS-OTHER",
        fullName: "Foreign Customer",
        sortName: "foreign customer",
        phone: "0712222222",
        phoneNormalized: "254712222222",
        category: "individual",
        preferredChannel: "sms",
        status: "active",
        branchId,
        registeredAt: new Date().toISOString(),
      });

      it("isolates carpet listings and inventory configuration by workspace", async () => {
        const { owner, t, mainBranch } = await setUpBusiness();
        const foreign = await t.run(async (ctx) => {
          const workspaceId = await ctx.db.insert("workspaces", {
            name: "Other Business",
            slug: "other-business",
            status: "active",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
          const branchId = await ctx.db.insert("branches", {
            workspaceId,
            name: "Other Main",
            code: "OM",
            active: true,
          });
          const customerId = await ctx.db.insert("customers", {
            workspaceId,
            number: "CUS-OTHER",
            fullName: "Other Customer",
            sortName: "other customer",
            phone: "0712222222",
            phoneNormalized: "254712222222",
            category: "individual",
            preferredChannel: "sms",
            status: "active",
            branchId,
            registeredAt: new Date().toISOString(),
          });
          const orderId = await ctx.db.insert("carpetOrders", {
            workspaceId,
            number: "CPO-00001",
            branchId,
            customerId,
            customerName: "Other Customer",
            customerPhone: "0712222222",
            pickupLocation: "Other pickup",
            deliveryLocation: "Other delivery",
            pickupDate: "2026-12-28",
            expectedCompletionDate: "2026-12-29",
            carpetCount: 1,
            itemsSubtotalCents: 1000,
            minimumOrderAdjustmentCents: 0,
            transportFeeCents: 0,
            discountCents: 0,
            totalCents: 1000,
            paidCents: 0,
            status: "registered",
            createdAt: new Date().toISOString(),
            createdByName: "Other Owner",
          });
          await ctx.db.insert("businessSettings", {
            workspaceId,
            name: "Other Business",
            currency: "USD",
            departments: [],
          });
          await ctx.db.insert("washServices", {
            workspaceId,
            name: "Other Tenant Wash",
            kind: "service",
            pricing: "fixed",
            priceCents: 1000,
            durationMinutes: 20,
            includes: [],
            commissionType: "none",
            commissionValue: 0,
            active: true,
          });
          return { orderId };
        });

        const carpetOrders = await owner.query(api.carpet.queries.list, {
          paginationOpts: { numItems: 20, cursor: null },
        });
        expect(carpetOrders.page.map((order) => order._id)).not.toContain(
          foreign.orderId,
        );

        const inventory = await owner.query(api.inventory.workspace, {
          branchId: mainBranch,
        });
        expect(inventory.currency).toBe("KES");
        expect(
          inventory.washServices.map((service) => service.name),
        ).not.toContain("Other Tenant Wash");
      });
    });

    expect(
      await owner.query(api.customers.queries.search, { term: "0712" }),
    ).toEqual([]);
    expect(
      await owner.query(api.customers.queries.get, {
        customerId: foreignCustomerId,
      }),
    ).toBeNull();
    const exported = await owner.mutation(api.customers.mutations.exportPage, {
      paginationOpts: { numItems: 20, cursor: null },
    });
    expect(exported.page.map((customer) => customer._id)).toContain(
      ownCustomerId,
    );
    expect(exported.page.map((customer) => customer._id)).not.toContain(
      foreignCustomerId,
    );
    await expect(
      owner.mutation(api.customers.mutations.setStatus, {
        customerIds: [foreignCustomerId],
        status: "blocked",
      }),
    ).rejects.toThrow("Customer not found");
  });
});
