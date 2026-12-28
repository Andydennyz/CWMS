import { internalMutation } from "./_generated/server";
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
    for (const defaults of DEFAULT_ROLES) {
      const role = await ctx.db
        .query("roles")
        .withIndex("by_key", (q) => q.eq("key", defaults.key))
        .first();
      if (!role && defaults.key === "finance_manager") {
        await ctx.db.insert("roles", {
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
