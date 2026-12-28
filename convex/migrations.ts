import { internalMutation } from "./_generated/server";
import { createWorkspace } from "./lib/workspaces";
import { fail } from "./lib/errors";
import { DEFAULT_ROLES, isPermission } from "./shared/permissions";

const CAR_WASH_PREFIXES = ["washes.", "payments.", "commissions."];
const BILLING_PREFIXES = ["pos.", "billing."];
const INVENTORY_PREFIXES = ["inventory."];
const FINANCE_PREFIXES = ["finance."];
const REPORTS_PREFIXES = ["reports."];
const NOTIFICATION_PREFIXES = ["notifications."];

/**
 * Roles seeded before car wash operations existed get its default permissions.
 * Safe to run again: it only adds what is missing.
 */
export const addCarWashPermissions = internalMutation({
  args: {},
  handler: async (ctx) => {
    let updated = 0;
    for (const defaults of DEFAULT_ROLES) {
      const role = await ctx.db
        .query("roles")
        .withIndex("by_key", (q) => q.eq("key", defaults.key))
        .first();
      if (!role || !role.system || role.fullAccess) continue;
      const added = defaults.permissions.filter(
        (p) =>
          CAR_WASH_PREFIXES.some((prefix) => p.startsWith(prefix)) &&
          !role.permissions.includes(p),
      );
      if (added.length === 0) continue;
      await ctx.db.patch("roles", role._id, {
        permissions: [...role.permissions.filter(isPermission), ...added],
      });
      updated += 1;
    }
    return updated;
  },
});

/**
 * Roles seeded before POS & Billing existed get their current system defaults.
 * Safe to rerun: it adds missing permissions without removing custom grants.
 */
export const addBillingPermissions = internalMutation({
  args: {},
  handler: async (ctx) => {
    let updated = 0;
    for (const defaults of DEFAULT_ROLES) {
      const role = await ctx.db
        .query("roles")
        .withIndex("by_key", (q) => q.eq("key", defaults.key))
        .first();
      if (!role || !role.system || role.fullAccess) continue;
      const added = defaults.permissions.filter(
        (permission) =>
          BILLING_PREFIXES.some((prefix) => permission.startsWith(prefix)) &&
          !role.permissions.includes(permission),
      );
      if (added.length === 0) continue;
      await ctx.db.patch("roles", role._id, {
        permissions: [...role.permissions.filter(isPermission), ...added],
      });
      updated += 1;
    }
    return updated;
  },
});

/**
 * Existing system roles receive Inventory permissions without losing custom
 * grants. Run this once on deployments that predate Inventory.
 */
export const addInventoryPermissions = internalMutation({
  args: {},
  handler: async (ctx) => {
    let updated = 0;
    for (const defaults of DEFAULT_ROLES) {
      const role = await ctx.db
        .query("roles")
        .withIndex("by_key", (q) => q.eq("key", defaults.key))
        .first();
      if (!role || !role.system || role.fullAccess) continue;
      const added = defaults.permissions.filter(
        (permission) =>
          INVENTORY_PREFIXES.some((prefix) => permission.startsWith(prefix)) &&
          !role.permissions.includes(permission),
      );
      if (added.length === 0) continue;
      await ctx.db.patch("roles", role._id, {
        permissions: [...role.permissions.filter(isPermission), ...added],
      });
      updated += 1;
    }
    return updated;
  },
});

/**
 * Adds Finance permissions to existing system roles and seeds the new
 * Finance Manager system role when migrating an existing deployment.
 */
export const addFinancePermissions = internalMutation({
  args: {},
  handler: async (ctx) => {
    let updated = 0;
    const ownerRole = await ctx.db
      .query("roles")
      .withIndex("by_key", (q) => q.eq("key", "super_admin"))
      .first();
    for (const defaults of DEFAULT_ROLES) {
      const role = await ctx.db
        .query("roles")
        .withIndex("by_key", (q) => q.eq("key", defaults.key))
        .first();
      if (!role && defaults.key === "finance_manager") {
        await ctx.db.insert("roles", {
          workspaceId: ownerRole?.workspaceId,
          key: defaults.key,
          name: defaults.name,
          fullAccess: defaults.fullAccess,
          system: true,
          permissions: defaults.permissions,
        });
        updated += 1;
        continue;
      }
      if (!role || !role.system || role.fullAccess) continue;
      const added = defaults.permissions.filter(
        (permission) =>
          FINANCE_PREFIXES.some((prefix) => permission.startsWith(prefix)) &&
          !role.permissions.includes(permission),
      );
      if (added.length === 0) continue;
      await ctx.db.patch("roles", role._id, {
        permissions: [...role.permissions.filter(isPermission), ...added],
      });
      updated += 1;
    }
    return updated;
  },
});

/**
 * Adds Reports access to existing system roles without removing custom grants.
 */
export const addReportsPermissions = internalMutation({
  args: {},
  handler: async (ctx) => {
    let updated = 0;
    for (const defaults of DEFAULT_ROLES) {
      const role = await ctx.db
        .query("roles")
        .withIndex("by_key", (q) => q.eq("key", defaults.key))
        .first();
      if (!role || !role.system || role.fullAccess) continue;
      const added = defaults.permissions.filter(
        (permission) =>
          REPORTS_PREFIXES.some((prefix) => permission.startsWith(prefix)) &&
          !role.permissions.includes(permission),
      );
      if (added.length === 0) continue;
      await ctx.db.patch("roles", role._id, {
        permissions: [...role.permissions.filter(isPermission), ...added],
      });
      updated += 1;
    }
    return updated;
  },
});

/**
 * Adds Notifications permissions to existing system roles without removing
 * custom grants.
 */
export const addNotificationPermissions = internalMutation({
  args: {},
  handler: async (ctx) => {
    let updated = 0;
    for (const defaults of DEFAULT_ROLES) {
      const role = await ctx.db
        .query("roles")
        .withIndex("by_key", (q) => q.eq("key", defaults.key))
        .first();
      if (!role || !role.system || role.fullAccess) continue;
      const added = defaults.permissions.filter(
        (permission) =>
          NOTIFICATION_PREFIXES.some((prefix) =>
            permission.startsWith(prefix),
          ) && !role.permissions.includes(permission),
      );
      if (added.length === 0) continue;
      await ctx.db.patch("roles", role._id, {
        permissions: [...role.permissions.filter(isPermission), ...added],
      });
      updated += 1;
    }
    return updated;
  },
});

/**
 * Creates the initial workspace and backfills its core records in bounded,
 * repeatable batches. Run repeatedly until every updated count is zero.
 */
export const migrateInitialWorkspaceCore = internalMutation({
  args: {},
  handler: async (ctx) => {
    const businesses = await ctx.db.query("businessSettings").take(2);
    if (businesses.length === 0) {
      return { workspaceId: null, updated: {}, complete: true };
    }
    if (businesses.length > 1) {
      fail("CONFLICT", "Expected one legacy business settings record");
    }

    const business = businesses[0];
    let workspaceId = business.workspaceId;
    if (!workspaceId) {
      const workspaces = await ctx.db.query("workspaces").take(2);
      if (workspaces.length > 1) {
        fail("CONFLICT", "Cannot identify the legacy workspace automatically");
      }
      const ownerRole = await ctx.db
        .query("roles")
        .withIndex("by_key", (q) => q.eq("key", "super_admin"))
        .first();
      const owner = ownerRole
        ? await ctx.db
            .query("employees")
            .withIndex("by_roleId", (q) => q.eq("roleId", ownerRole._id))
            .first()
        : null;
      workspaceId =
        workspaces[0]?._id ??
        (await createWorkspace(ctx, {
          name: business.name,
          ownerEmail: owner?.email,
        }));
      await ctx.db.patch("businessSettings", business._id, { workspaceId });
    } else if (!(await ctx.db.get("workspaces", workspaceId))) {
      fail("CONFLICT", "The business references a workspace that does not exist");
    }

    const batchSize = 500;
    const updated = {
      branches: 0,
      roles: 0,
      employees: 0,
      customers: 0,
      counters: 0,
      dailyStats: 0,
      auditLogs: 0,
      billingSettings: 0,
      vehicles: 0,
      washServices: 0,
      washBays: 0,
      washSettings: 0,
      washCommissionRates: 0,
      washJobs: 0,
      washWork: 0,
      carpetOrders: 0,
      carpets: 0,
    };

    const branches = await ctx.db
      .query("branches")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", undefined))
      .take(batchSize);
    for (const branch of branches) {
      await ctx.db.patch("branches", branch._id, { workspaceId });
    }
    updated.branches = branches.length;

    const roles = await ctx.db
      .query("roles")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", undefined))
      .take(batchSize);
    for (const role of roles) {
      await ctx.db.patch("roles", role._id, { workspaceId });
    }
    updated.roles = roles.length;

    const employees = await ctx.db
      .query("employees")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", undefined))
      .take(batchSize);
    for (const employee of employees) {
      await ctx.db.patch("employees", employee._id, { workspaceId });
    }
    updated.employees = employees.length;

    const customers = await ctx.db
      .query("customers")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", undefined))
      .take(batchSize);
    for (const customer of customers) {
      await ctx.db.patch("customers", customer._id, { workspaceId });
    }
    updated.customers = customers.length;

    const counters = await ctx.db
      .query("counters")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", undefined))
      .take(batchSize);
    for (const counter of counters) {
      await ctx.db.patch("counters", counter._id, { workspaceId });
    }
    updated.counters = counters.length;

    const dailyStats = await ctx.db
      .query("dailyStats")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", undefined))
      .take(batchSize);
    for (const stat of dailyStats) {
      await ctx.db.patch("dailyStats", stat._id, { workspaceId });
    }
    updated.dailyStats = dailyStats.length;

    const auditLogs = await ctx.db
      .query("auditLogs")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", undefined))
      .take(batchSize);
    for (const log of auditLogs) {
      await ctx.db.patch("auditLogs", log._id, { workspaceId });
    }
    updated.auditLogs = auditLogs.length;

    const billingSettings = await ctx.db
      .query("billingSettings")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", undefined))
      .take(batchSize);
    for (const settings of billingSettings) {
      await ctx.db.patch("billingSettings", settings._id, { workspaceId });
    }
    updated.billingSettings = billingSettings.length;

    const vehicles = await ctx.db
      .query("vehicles")
      .withIndex("by_workspaceId_and_plateNormalized", (q) =>
        q.eq("workspaceId", undefined),
      )
      .take(batchSize);
    for (const vehicle of vehicles) {
      const customer = await ctx.db.get("customers", vehicle.customerId);
      await ctx.db.patch("vehicles", vehicle._id, {
        workspaceId: customer?.workspaceId ?? workspaceId,
      });
    }
    updated.vehicles = vehicles.length;

    const washServices = await ctx.db
      .query("washServices")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", undefined))
      .take(batchSize);
    for (const service of washServices) {
      await ctx.db.patch("washServices", service._id, { workspaceId });
    }
    updated.washServices = washServices.length;

    const washBays = await ctx.db
      .query("washBays")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", undefined))
      .take(batchSize);
    for (const bay of washBays) {
      await ctx.db.patch("washBays", bay._id, { workspaceId });
    }
    updated.washBays = washBays.length;

    const washSettings = await ctx.db
      .query("washSettings")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", undefined))
      .take(batchSize);
    for (const settings of washSettings) {
      await ctx.db.patch("washSettings", settings._id, { workspaceId });
    }
    updated.washSettings = washSettings.length;

    const commissionRates = await ctx.db
      .query("washCommissionRates")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", undefined))
      .take(batchSize);
    for (const rate of commissionRates) {
      const employee = await ctx.db.get("employees", rate.employeeId);
      await ctx.db.patch("washCommissionRates", rate._id, {
        workspaceId: employee?.workspaceId ?? workspaceId,
      });
    }
    updated.washCommissionRates = commissionRates.length;

    const washJobs = await ctx.db
      .query("washJobs")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", undefined))
      .take(batchSize);
    for (const job of washJobs) {
      await ctx.db.patch("washJobs", job._id, { workspaceId });
    }
    updated.washJobs = washJobs.length;

    const washWork = await ctx.db
      .query("washWork")
      .withIndex("by_workspaceId_and_day", (q) =>
        q.eq("workspaceId", undefined),
      )
      .take(batchSize);
    for (const work of washWork) {
      await ctx.db.patch("washWork", work._id, { workspaceId });
    }
    updated.washWork = washWork.length;

    const carpetOrders = await ctx.db
      .query("carpetOrders")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", undefined))
      .take(batchSize);
    for (const order of carpetOrders) {
      const branch = await ctx.db.get("branches", order.branchId);
      await ctx.db.patch("carpetOrders", order._id, {
        workspaceId: branch?.workspaceId ?? workspaceId,
      });
    }
    updated.carpetOrders = carpetOrders.length;

    const carpets = await ctx.db
      .query("carpets")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", undefined))
      .take(batchSize);
    for (const carpet of carpets) {
      const branch = await ctx.db.get("branches", carpet.branchId);
      await ctx.db.patch("carpets", carpet._id, {
        workspaceId: branch?.workspaceId ?? workspaceId,
      });
    }
    updated.carpets = carpets.length;

    return {
      workspaceId,
      updated,
      complete: Object.values(updated).every((count) => count < batchSize),
    };
  },
});
