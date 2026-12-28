import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { branchScope, requirePermission } from "../lib/access";
import { diffFields, logAudit } from "../lib/audit";
import { fail, optionalText, requireText } from "../lib/errors";

export const list = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requirePermission(ctx, "branches.manage");
    const everyBranch = viewer.employee.workspaceId
      ? await ctx.db
          .query("branches")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", viewer.employee.workspaceId),
          )
          .take(100)
      : await ctx.db.query("branches").take(100);
    const branches = viewer.permissions.includes("branches.all")
      ? everyBranch
      : everyBranch.filter((branch) => branch._id === viewer.employee.branchId);
    return await Promise.all(
      branches.map(async (branch) => {
        const manager = branch.managerId
          ? await ctx.db.get("employees", branch.managerId)
          : null;
        const staff = await ctx.db
          .query("employees")
          .withIndex("by_branchId", (q) => q.eq("branchId", branch._id))
          .take(200);
        return {
          ...branch,
          managerName: manager?.fullName,
          staff: staff.map((e) => ({ _id: e._id, fullName: e.fullName })),
        };
      }),
    );
  },
});

export const save = mutation({
  args: {
    branchId: v.optional(v.id("branches")),
    name: v.string(),
    code: v.string(),
    address: v.optional(v.string()),
    phone: v.optional(v.string()),
    managerId: v.optional(v.id("employees")),
    active: v.boolean(),
  },
  handler: async (ctx, { branchId, ...args }) => {
    const staff = await requirePermission(ctx, "branches.manage");
    if (branchId) branchScope(staff, branchId);
    if (!staff.permissions.includes("branches.all") && branchId !== staff.employee.branchId) {
      fail("FORBIDDEN", "You can only edit your own branch");
    }
    const code = requireText(args.code, "Branch code", 8).toUpperCase();
    const sameCode = staff.employee.workspaceId
      ? await ctx.db
          .query("branches")
          .withIndex("by_workspaceId_and_code", (q) =>
            q
              .eq("workspaceId", staff.employee.workspaceId)
              .eq("code", code),
          )
          .first()
      : await ctx.db
          .query("branches")
          .withIndex("by_code", (q) => q.eq("code", code))
          .first();
    if (sameCode && sameCode._id !== branchId) fail("CONFLICT", "Another branch uses this code");
    if (args.managerId) {
      const manager = await ctx.db.get("employees", args.managerId);
      if (
        !manager ||
        manager.branchId !== branchId ||
        (staff.employee.workspaceId &&
          manager.workspaceId !== staff.employee.workspaceId)
      ) {
        fail("BAD_REQUEST", "The manager must belong to this branch");
      }
    }
    const fields = {
      name: requireText(args.name, "Branch name"),
      code,
      address: optionalText(args.address, "Address", 300),
      phone: optionalText(args.phone, "Phone", 30),
      managerId: args.managerId,
      active: args.active,
    };

    if (!branchId) {
      if (staff.workspaceBranchIds.length >= 100) {
        fail("BAD_REQUEST", "This workspace has reached the 100-branch limit");
      }
      const id = await ctx.db.insert("branches", {
        ...fields,
        workspaceId: staff.employee.workspaceId,
      });
      await logAudit(ctx, staff, {
        action: "branch.created",
        entityType: "branch",
        entityId: id,
        summary: `Added the ${fields.name} branch`,
        branchId: id,
      });
      return id;
    }

    const existing = await ctx.db.get("branches", branchId);
    if (!existing) fail("NOT_FOUND", "Branch not found");
    if (existing.active && !fields.active) {
      const branches = staff.employee.workspaceId
        ? await ctx.db
            .query("branches")
            .withIndex("by_workspaceId", (q) =>
              q.eq("workspaceId", staff.employee.workspaceId),
            )
            .take(100)
        : await ctx.db.query("branches").take(100);
      if (branches.filter((b) => b.active).length <= 1) {
        fail("BAD_REQUEST", "At least one branch must stay active");
      }
    }
    const changes = diffFields<Record<string, unknown>>(existing, fields, {
      name: "Name",
      code: "Code",
      address: "Address",
      phone: "Phone",
      managerId: "Manager",
      active: "Active",
    });
    if (changes.length === 0) return branchId;
    await ctx.db.patch("branches", branchId, fields);
    await logAudit(ctx, staff, {
      action: "branch.updated",
      entityType: "branch",
      entityId: branchId,
      summary: `Updated the ${fields.name} branch`,
      // Manager is stored as an id; show that it changed rather than the raw value.
      changes: changes.map((c) => (c.field === "Manager" ? { field: "Manager" } : c)),
      branchId,
    });
    return branchId;
  },
});
