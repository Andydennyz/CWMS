import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { requirePermission, requireStaff, type Staff } from "../lib/access";
import { diffFields, logAudit } from "../lib/audit";
import { fail, requireText } from "../lib/errors";
import {
  canGrant,
  effectivePermissions,
  isPermission,
  type Permission,
} from "../shared/permissions";

export const list = query({
  args: {},
  handler: async (ctx) => {
    const staff = await requireStaff(ctx);
    if (!staff.permissions.some((p) => p === "staff.view" || p === "roles.manage")) {
      fail("FORBIDDEN", "Your role does not allow this");
    }
    const roles = staff.employee.workspaceId
      ? await ctx.db
          .query("roles")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", staff.employee.workspaceId),
          )
          .take(100)
      : await ctx.db.query("roles").take(100);
    return roles.map((role) => {
      const permissions = effectivePermissions(role);
      return {
        _id: role._id,
        name: role.name,
        fullAccess: role.fullAccess,
        system: role.system,
        permissions,
        assignable: canGrant(staff.permissions, permissions),
      };
    });
  },
});

function cleanPermissions(staff: Staff, permissions: string[]): Permission[] {
  const unique = [...new Set(permissions)].filter(isPermission);
  if (!canGrant(staff.permissions, unique)) {
    fail("FORBIDDEN", "You cannot grant access you do not have");
  }
  return unique;
}

export const create = mutation({
  args: { name: v.string(), permissions: v.array(v.string()) },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "roles.manage");
    const name = requireText(args.name, "Role name", 60);
    const roles = staff.employee.workspaceId
      ? await ctx.db
          .query("roles")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", staff.employee.workspaceId),
          )
          .take(100)
      : await ctx.db.query("roles").take(100);
    if (roles.length >= 100) fail("BAD_REQUEST", "Role limit reached");
    if (roles.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
      fail("CONFLICT", "A role with this name already exists");
    }
    const roleId = await ctx.db.insert("roles", {
      workspaceId: staff.employee.workspaceId,
      key: name.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
      name,
      fullAccess: false,
      system: false,
      permissions: cleanPermissions(staff, args.permissions),
    });
    await logAudit(ctx, staff, {
      action: "role.created",
      entityType: "role",
      entityId: roleId,
      summary: `Created the ${name} role`,
    });
    return roleId;
  },
});

export const updatePermissions = mutation({
  args: { roleId: v.id("roles"), permissions: v.array(v.string()) },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "roles.manage");
    const role = await ctx.db.get("roles", args.roleId);
    if (!role) fail("NOT_FOUND", "Role not found");
    if (staff.employee.workspaceId && role.workspaceId !== staff.employee.workspaceId) {
      fail("NOT_FOUND", "Role not found");
    }
    if (role.fullAccess) fail("FORBIDDEN", "Full access roles cannot be changed");
    if (role._id === staff.role._id) fail("FORBIDDEN", "You cannot change your own role");
    if (!canGrant(staff.permissions, effectivePermissions(role))) {
      fail("FORBIDDEN", "You cannot change a role with more access than yours");
    }
    const permissions = cleanPermissions(staff, args.permissions);
    const changes = diffFields<Record<string, unknown>>(
      { permissions: [...role.permissions].sort() },
      { permissions: [...permissions].sort() },
      { permissions: "Permissions" },
    );
    if (changes.length === 0) return null;
    await ctx.db.patch("roles", role._id, { permissions });
    await logAudit(ctx, staff, {
      action: "role.permissions_changed",
      entityType: "role",
      entityId: role._id,
      summary: `Changed permissions of ${role.name}`,
      changes,
    });
    return null;
  },
});
