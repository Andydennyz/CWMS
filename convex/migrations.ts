import { internalMutation } from "./_generated/server";
import { DEFAULT_ROLES, isPermission } from "./shared/permissions";

const CAR_WASH_PREFIXES = ["washes.", "payments.", "commissions."];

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
        (p) => CAR_WASH_PREFIXES.some((prefix) => p.startsWith(prefix)) && !role.permissions.includes(p),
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
