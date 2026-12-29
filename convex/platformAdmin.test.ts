import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { convexTest } from "convex-test";

describe("platform administrator access", () => {
  it("allows only verified identities matching the administrator allowlist", async () => {
    const t = convexTest(schema, modules);

    const firstAdmin = t.withIdentity({
      tokenIdentifier: "test|admin",
      subject: "admin",
      email: "ANDYWESONGA@GMAIL.COM",
      emailVerified: true,
    });
    await expect(
      firstAdmin.query(api.platformAdmin.getSession, {}),
    ).resolves.toEqual({
      email: "andywesonga@gmail.com",
    });

    const secondAdmin = t.withIdentity({
      tokenIdentifier: "test|second-admin",
      subject: "second-admin",
      email: "andywesonga43@gmail.com",
      emailVerified: true,
    });
    await expect(
      secondAdmin.query(api.platformAdmin.getSession, {}),
    ).resolves.toEqual({
      email: "andywesonga43@gmail.com",
    });
  });

  it("rejects unverified and non-allowlisted identities", async () => {
    const t = convexTest(schema, modules);
    const unverified = t.withIdentity({
      tokenIdentifier: "test|unverified",
      subject: "unverified",
      email: "andywesonga@gmail.com",
      emailVerified: false,
    });
    const otherUser = t.withIdentity({
      tokenIdentifier: "test|other",
      subject: "other",
      email: "other@example.com",
      emailVerified: true,
    });

    await expect(
      unverified.query(api.platformAdmin.getSession, {}),
    ).rejects.toThrow("not a platform administrator");
    await expect(
      otherUser.query(api.platformAdmin.getSession, {}),
    ).rejects.toThrow("not a platform administrator");
    await expect(t.query(api.platformAdmin.getSession, {})).rejects.toThrow(
      "Please sign in",
    );
  });

  it("reports legacy records as a pending migration when no workspace exists", async () => {
    const t = convexTest(schema, modules);
    const admin = t.withIdentity({
      tokenIdentifier: "test|platform-owner",
      subject: "platform-owner",
      email: "andywesonga@gmail.com",
      emailVerified: true,
    });
    await t.run(async (ctx) => {
      await ctx.db.insert("businessSettings", {
        name: "Legacy Wash",
        currency: "KES",
        departments: ["Management"],
      });
    });

    const audit = await admin.query(
      api.platformAdmin.getTenantIsolationAudit,
      {},
    );
    expect(audit.status).toBe("migration-required");
    expect(audit.migrationRequired).toBe(true);
    expect(audit.legacyTables).toContain("businessSettings");
    expect(audit.issues).toEqual([]);
  });

  it("confirms subscription payments and extends expiry without overriding manual suspension", async () => {
    const t = convexTest(schema, modules);
    const admin = t.withIdentity({
      tokenIdentifier: "test|platform-owner",
      subject: "platform-owner",
      email: "andywesonga@gmail.com",
      emailVerified: true,
    });
    const workspaceId = await admin.mutation(
      api.platformAdmin.createWorkspace,
      {
        name: "Renewal Test Wash",
        ownerName: "Tenant Owner",
        ownerEmail: "renewal@example.com",
        branchName: "Main",
        branchCode: "RN",
        currency: "KES",
      },
    );
    const expiredAt = Date.now() - 24 * 60 * 60 * 1000;
    await t.run(async (ctx) => {
      await ctx.db.patch("workspaces", workspaceId, {
        status: "suspended",
        trialStartedAt: expiredAt - 14 * 24 * 60 * 60 * 1000,
        trialEndsAt: expiredAt,
        subscriptionStatus: "expired",
        suspensionReason: "trial_expired",
      });
    });

    const confirmed = await admin.mutation(
      api.platformAdmin.confirmWorkspacePayment,
      {
        workspaceId,
        amountCents: 40_000,
        reference: "manual-001",
      },
    );
    expect(confirmed.paidUntilAt).toBeGreaterThan(Date.now());
    await t.mutation(internal.subscriptions.expireWorkspace, {
      workspaceId,
      expectedExpiryAt: expiredAt,
    });
    const renewed = await admin.query(api.platformAdmin.getWorkspace, {
      workspaceId,
    });
    expect(renewed?.status).toBe("active");
    await expect(
      admin.mutation(api.platformAdmin.confirmWorkspacePayment, {
        workspaceId,
        amountCents: 40_000,
        reference: "manual-001",
      }),
    ).rejects.toThrow("already been recorded");
    await admin.mutation(api.platformAdmin.setWorkspaceStatus, {
      workspaceId,
      status: "suspended",
      reason: "Platform review",
    });
    const extended = await admin.mutation(
      api.platformAdmin.extendWorkspaceSubscription,
      { workspaceId, days: 7 },
    );
    const details = await admin.query(api.platformAdmin.getWorkspace, {
      workspaceId,
    });
    expect(extended.paidUntilAt).toBeGreaterThan(confirmed.paidUntilAt);
    expect(details).toMatchObject({
      status: "suspended",
      suspensionReason: "manual",
    });

    await admin.mutation(api.platformAdmin.setWorkspaceStatus, {
      workspaceId,
      status: "active",
      reason: "Review complete",
    });
    const restored = await admin.query(api.platformAdmin.getWorkspace, {
      workspaceId,
    });
    expect(restored?.status).toBe("active");
    expect(restored?.suspensionReason).toBeUndefined();
  });

  it("creates and manages workspaces and tenant CRM for platform admins", async () => {
    const t = convexTest(schema, modules);
    const admin = t.withIdentity({
      tokenIdentifier: "test|platform-owner",
      subject: "platform-owner",
      email: "andywesonga@gmail.com",
      emailVerified: true,
    });
    const workspaceId = await admin.mutation(
      api.platformAdmin.createWorkspace,
      {
        name: "Shine Car Wash",
        ownerName: "Tenant Owner",
        ownerEmail: "tenant@example.com",
        branchName: "Main",
        branchCode: "MN",
        currency: "KES",
      },
    );
    const details = await admin.query(api.platformAdmin.getWorkspace, {
      workspaceId,
    });
    expect(details?.business?.name).toBe("Shine Car Wash");
    expect(details?.branches).toHaveLength(1);

    const ownerInvite = await t.run(async (ctx) =>
      ctx.db
        .query("employees")
        .withIndex("by_workspaceId", (q) => q.eq("workspaceId", workspaceId))
        .first(),
    );
    expect(ownerInvite?.email).toBe("tenant@example.com");
    expect(ownerInvite?.userId).toBeUndefined();

    const customerId = await t.run(async (ctx) => {
      const branchId = details!.branches[0]._id;
      return await ctx.db.insert("customers", {
        workspaceId,
        number: "CUS-00001",
        fullName: "Tenant Customer",
        sortName: "tenant customer",
        phone: "0712345678",
        phoneNormalized: "254712345678",
        category: "individual",
        preferredChannel: "sms",
        status: "active",
        branchId,
        registeredAt: new Date().toISOString(),
      });
    });
    const customers = await admin.query(
      api.platformAdmin.listWorkspaceCustomers,
      {
        workspaceId,
        paginationOpts: { numItems: 10, cursor: null },
      },
    );
    expect(customers.page.map((customer) => customer._id)).toContain(
      customerId,
    );

    await admin.mutation(api.platformAdmin.setWorkspaceStatus, {
      workspaceId,
      status: "suspended",
      reason: "Account review",
    });
    await admin.mutation(api.platformAdmin.setWorkspaceStatus, {
      workspaceId,
      status: "suspended",
    });
    await admin.mutation(api.platformAdmin.setWorkspaceStatus, {
      workspaceId,
      status: "active",
      reason: "Review complete",
    });
    const audit = await admin.query(api.platformAdmin.listAuditLog, {
      paginationOpts: { numItems: 10, cursor: null },
      workspaceId,
    });
    expect(audit.page.map((row) => row.action)).toEqual([
      "workspace.restored",
      "workspace.suspended",
      "workspace.created",
    ]);

    const summary = await admin.query(api.platformAdmin.getWorkspaceSummary, {
      workspaceId,
    });
    expect(summary).toMatchObject({
      branches: 1,
      employees: 1,
      activeEmployees: 1,
      customers: 1,
    });

    const employees = await admin.query(
      api.platformAdmin.listWorkspaceEmployees,
      {
        workspaceId,
        paginationOpts: { numItems: 10, cursor: null },
      },
    );
    expect(employees.page).toHaveLength(1);
    expect(employees.page[0].role?.key).toBe("super_admin");

    const isolation = await admin.query(
      api.platformAdmin.getTenantIsolationAudit,
      {},
    );
    expect(isolation.status).toBe("healthy");

    const otherUser = t.withIdentity({
      tokenIdentifier: "test|tenant",
      subject: "tenant",
      email: "tenant@example.com",
      emailVerified: true,
    });
    await expect(
      otherUser.mutation(api.platformAdmin.setWorkspaceStatus, {
        workspaceId,
        status: "suspended",
        reason: "Unauthorized",
      }),
    ).rejects.toThrow("not a platform administrator");
  });
});
