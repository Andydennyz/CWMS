import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { getUser, requireUser } from "./lib/access";
import { logAudit } from "./lib/audit";
import { nextNumber } from "./lib/counters";
import { fail, optionalText, requireText } from "./lib/errors";
import { createWorkspace } from "./lib/workspaces";
import { EMAIL_PATTERN } from "./shared/customers";
import { DEFAULT_ROLES, effectivePermissions } from "./shared/permissions";
import { businessDay } from "./shared/time";

async function findInvite(ctx: QueryCtx): Promise<Doc<"employees"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  // An unverified email could belong to anyone, so it never claims an invite.
  if (!identity?.email || identity.emailVerified !== true) return null;
  const matches = await ctx.db
    .query("employees")
    .withIndex("by_email", (q) => q.eq("email", identity.email?.toLowerCase()))
    .take(5);
  return matches.find((e) => !e.userId && e.status === "active") ?? null;
}

export const get = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user) return { status: "signed_out" as const };

    const employee = await ctx.db
      .query("employees")
      .withIndex("by_userId", (q) => q.eq("userId", user._id))
      .unique();
    if (!employee) {
      if ((await ctx.db.query("businessSettings").take(1)).length === 0) {
        return { status: "setup_required" as const };
      }
      const invite = await findInvite(ctx);
      if (invite) {
        const inviteBusiness = invite.workspaceId
          ? await ctx.db
              .query("businessSettings")
              .withIndex("by_workspaceId", (q) =>
                q.eq("workspaceId", invite.workspaceId),
              )
              .first()
          : await ctx.db.query("businessSettings").first();
        return {
          status: "invited" as const,
          businessName: inviteBusiness?.name ?? "your workspace",
        };
      }
      return {
        status: "no_access" as const,
        businessName: "This workspace",
        email: user.email,
      };
    }

    const business = employee.workspaceId
      ? await ctx.db
          .query("businessSettings")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", employee.workspaceId),
          )
          .first()
      : await ctx.db.query("businessSettings").first();
    if (!business) return { status: "setup_required" as const };

    if (employee.status !== "active") {
      return { status: "suspended" as const, businessName: business.name };
    }
    const role = await ctx.db.get("roles", employee.roleId);
    if (!role)
      return { status: "suspended" as const, businessName: business.name };
    let subscription:
      | {
          status: Doc<"workspaces">["subscriptionStatus"];
          trialEndsAt?: number;
          paidUntilAt?: number;
          canRenew: boolean;
        }
      | undefined;
    if (employee.workspaceId) {
      const workspace = await ctx.db.get("workspaces", employee.workspaceId);
      if (!workspace) {
        return { status: "suspended" as const, businessName: business.name };
      }
      const subscriptionExpiry = workspace.paidUntilAt ?? workspace.trialEndsAt;
      if (
        workspace.suspensionReason !== "manual" &&
        subscriptionExpiry !== undefined &&
        subscriptionExpiry <= Date.now()
      ) {
        return {
          status: "subscription_expired" as const,
          businessName: business.name,
          expiresAt: subscriptionExpiry,
          canRenew: role.key === "super_admin",
        };
      }
      if (workspace.status !== "active") {
        return { status: "suspended" as const, businessName: business.name };
      }
      subscription = {
        status: workspace.subscriptionStatus,
        trialEndsAt: workspace.trialEndsAt,
        paidUntilAt: workspace.paidUntilAt,
        canRenew: role.key === "super_admin",
      };
    }

    const permissions = effectivePermissions(role);
    const branches = employee.workspaceId
      ? await ctx.db
          .query("branches")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", employee.workspaceId),
          )
          .take(100)
      : await ctx.db.query("branches").take(100);
    return {
      status: "active" as const,
      employee: {
        _id: employee._id,
        fullName: employee.fullName,
        branchId: employee.branchId,
        workspaceId: employee.workspaceId,
      },
      roleName: role.name,
      permissions,
      subscription,
      branches: branches
        .filter(
          (b) =>
            permissions.includes("branches.all") || b._id === employee.branchId,
        )
        .map((b) => ({
          _id: b._id,
          name: b.name,
          code: b.code,
          active: b.active,
        })),
      business: {
        name: business.name,
        currency: business.currency,
        departments: business.departments,
      },
    };
  },
});

/** One-time: the first person to finish setup becomes Super Administrator. */
export const setup = mutation({
  args: {
    businessName: v.string(),
    businessPhone: v.optional(v.string()),
    businessEmail: v.optional(v.string()),
    ownerName: v.string(),
    branchName: v.string(),
    branchCode: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (await ctx.db.query("businessSettings").first()) {
      fail("CONFLICT", "This business is already set up");
    }
    const email = optionalText(args.businessEmail, "Business email");
    if (email && !EMAIL_PATTERN.test(email))
      fail("BAD_REQUEST", "Enter a valid business email");

    const businessName = requireText(args.businessName, "Business name");
    const workspaceId = await createWorkspace(ctx, {
      name: businessName,
      ownerEmail: user.email,
      createdByUserId: user._id,
    });
    await ctx.db.insert("businessSettings", {
      workspaceId,
      name: businessName,
      phone: optionalText(args.businessPhone, "Business phone", 30),
      email,
      currency: "KES",
      departments: [
        "Management",
        "Car Wash",
        "Carpet Cleaning",
        "Logistics",
        "Finance",
        "Support",
      ],
    });
    const branchId = await ctx.db.insert("branches", {
      workspaceId,
      name: requireText(args.branchName, "Branch name"),
      code: requireText(args.branchCode, "Branch code", 8).toUpperCase(),
      active: true,
    });

    let ownerRoleId;
    for (const role of DEFAULT_ROLES) {
      const roleId = await ctx.db.insert("roles", {
        ...role,
        workspaceId,
        system: true,
      });
      if (role.key === "super_admin") ownerRoleId = roleId;
    }
    if (!ownerRoleId) fail("NOT_FOUND", "Administrator role missing");

    const employeeId = await ctx.db.insert("employees", {
      workspaceId,
      number: await nextNumber(ctx, "EMP", workspaceId),
      fullName: requireText(args.ownerName, "Your name"),
      email: user.email?.toLowerCase(),
      roleId: ownerRoleId,
      branchId,
      department: "Management",
      employmentDate: businessDay(new Date()),
      status: "active",
      userId: user._id,
    });
    await ctx.db.patch("branches", branchId, { managerId: employeeId });

    const employee = await ctx.db.get("employees", employeeId);
    const role = await ctx.db.get("roles", ownerRoleId);
    if (!employee || !role) fail("NOT_FOUND", "Setup failed");
    await logAudit(
      ctx,
      {
        user,
        employee,
        role,
        permissions: effectivePermissions(role),
        workspaceBranchIds: [branchId],
      },
      {
        action: "business.setup",
        entityType: "business",
        entityId: "business",
        summary: `Set up ${businessName}`,
      },
    );
    return null;
  },
});

export const acceptInvite = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const existing = await ctx.db
      .query("employees")
      .withIndex("by_userId", (q) => q.eq("userId", user._id))
      .unique();
    if (existing) fail("CONFLICT", "You already have an employee record");

    const invite = await findInvite(ctx);
    if (!invite)
      fail("NOT_FOUND", "No invitation found for your verified email");
    await ctx.db.patch("employees", invite._id, { userId: user._id });

    const role = await ctx.db.get("roles", invite.roleId);
    if (!role) fail("NOT_FOUND", "Your role no longer exists");
    await logAudit(
      ctx,
      {
        user,
        employee: invite,
        role,
        permissions: effectivePermissions(role),
        workspaceBranchIds: invite.branchId ? [invite.branchId] : [],
      },
      {
        action: "employee.joined",
        entityType: "employee",
        entityId: invite._id,
        summary: `${invite.fullName} accepted their invitation`,
        branchId: invite.branchId,
      },
    );
    return null;
  },
});
