import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { createWorkspace as createWorkspaceRecord } from "./lib/workspaces";
import { fail, optionalText, requireText } from "./lib/errors";
import { nextNumber } from "./lib/counters";
import { CURRENCIES, EMAIL_PATTERN } from "./shared/customers";
import { DEFAULT_ROLES } from "./shared/permissions";

const PLATFORM_ADMIN_EMAILS = new Set([
  "andywesonga@gmail.com",
  "andywesonga43@gmail.com",
]);

type AuthIdentity = {
  email?: string;
  emailVerified?: boolean;
};

function platformAdminEmail(identity: AuthIdentity | null): string | null {
  if (!identity || identity.emailVerified !== true || !identity.email) return null;
  const email = identity.email.trim().toLowerCase();
  return PLATFORM_ADMIN_EMAILS.has(email) ? email : null;
}

export async function requirePlatformAdmin(
  ctx: Pick<QueryCtx, "auth">,
): Promise<{ email: string }> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) fail("UNAUTHENTICATED", "Please sign in");

  const email = platformAdminEmail(identity);
  if (!email) fail("FORBIDDEN", "You are not a platform administrator");

  return { email };
}

export const getSession = query({
  args: {},
  handler: async (ctx) => requirePlatformAdmin(ctx),
});

async function writePlatformLog(
  ctx: MutationCtx,
  actorEmail: string,
  workspace: Pick<Doc<"workspaces">, "_id" | "name">,
  action: Doc<"platformAdminLogs">["action"],
  reason?: string,
) {
  await ctx.db.insert("platformAdminLogs", {
    actorEmail,
    workspaceId: workspace._id,
    workspaceName: workspace.name,
    action,
    reason,
    createdAt: new Date().toISOString(),
  });
}

export const listWorkspaces = query({
  args: {
    paginationOpts: paginationOptsValidator,
    status: v.optional(v.union(v.literal("active"), v.literal("suspended"))),
  },
  handler: async (ctx, args) => {
    await requirePlatformAdmin(ctx);
    const rows = args.status
      ? ctx.db
          .query("workspaces")
          .withIndex("by_status", (q) => q.eq("status", args.status!))
      : ctx.db.query("workspaces");
    const page = await rows.order("desc").paginate(args.paginationOpts);
    return {
      ...page,
      page: await Promise.all(
        page.page.map(async (workspace) => ({
          ...workspace,
          business: await ctx.db
            .query("businessSettings")
            .withIndex("by_workspaceId", (q) =>
              q.eq("workspaceId", workspace._id),
            )
            .first(),
        })),
      ),
    };
  },
});

export const getWorkspace = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requirePlatformAdmin(ctx);
    const workspace = await ctx.db.get("workspaces", args.workspaceId);
    if (!workspace) return null;
    const [business, branches] = await Promise.all([
      ctx.db
        .query("businessSettings")
        .withIndex("by_workspaceId", (q) =>
          q.eq("workspaceId", workspace._id),
        )
        .first(),
      ctx.db
        .query("branches")
        .withIndex("by_workspaceId", (q) =>
          q.eq("workspaceId", workspace._id),
        )
        .take(100),
    ]);
    return { ...workspace, business, branches };
  },
});

export const listWorkspaceCustomers = query({
  args: {
    workspaceId: v.id("workspaces"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    await requirePlatformAdmin(ctx);
    if (!(await ctx.db.get("workspaces", args.workspaceId))) {
      fail("NOT_FOUND", "Workspace not found");
    }
    return await ctx.db
      .query("customers")
      .withIndex("by_workspaceId", (q) =>
        q.eq("workspaceId", args.workspaceId),
      )
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

export const createWorkspace = mutation({
  args: {
    name: v.string(),
    ownerName: v.string(),
    ownerEmail: v.string(),
    branchName: v.string(),
    branchCode: v.string(),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    address: v.optional(v.string()),
    currency: v.string(),
  },
  handler: async (ctx, args) => {
    const admin = await requirePlatformAdmin(ctx);
    const name = requireText(args.name, "Workspace name", 100);
    const ownerName = requireText(args.ownerName, "Owner name", 100);
    const ownerEmail = requireText(args.ownerEmail, "Owner email", 254).toLowerCase();
    if (!EMAIL_PATTERN.test(ownerEmail)) {
      fail("BAD_REQUEST", "Enter a valid owner email address");
    }
    if (!CURRENCIES.some((currency) => currency === args.currency)) {
      fail("BAD_REQUEST", "Unsupported currency");
    }
    const businessEmail = optionalText(args.email, "Business email", 254)?.toLowerCase();
    if (businessEmail && !EMAIL_PATTERN.test(businessEmail)) {
      fail("BAD_REQUEST", "Enter a valid business email address");
    }
    const existingOwner = await ctx.db
      .query("employees")
      .withIndex("by_email", (q) => q.eq("email", ownerEmail))
      .first();
    if (existingOwner) {
      fail(
        "CONFLICT",
        "This email already belongs to an employee or workspace invitation",
      );
    }
    const branchName = requireText(args.branchName, "Branch name", 100);
    const branchCode = requireText(args.branchCode, "Branch code", 8).toUpperCase();
    const workspaceId = await createWorkspaceRecord(ctx, {
      name,
      ownerEmail,
    });
    const workspace = await ctx.db.get("workspaces", workspaceId);
    if (!workspace) fail("NOT_FOUND", "Workspace creation failed");

    await ctx.db.insert("businessSettings", {
      workspaceId,
      name,
      phone: optionalText(args.phone, "Business phone", 30),
      email: businessEmail,
      address: optionalText(args.address, "Business address", 300),
      currency: args.currency,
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
      name: branchName,
      code: branchCode,
      active: true,
    });

    let ownerRoleId: Id<"roles"> | undefined;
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
      fullName: ownerName,
      email: ownerEmail,
      roleId: ownerRoleId,
      branchId,
      department: "Management",
      employmentDate: new Date().toISOString().slice(0, 10),
      status: "active",
    });
    await ctx.db.patch("branches", branchId, { managerId: employeeId });
    await writePlatformLog(ctx, admin.email, workspace, "workspace.created");
    return workspaceId;
  },
});

export const setWorkspaceStatus = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    status: v.union(v.literal("active"), v.literal("suspended")),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const admin = await requirePlatformAdmin(ctx);
    const workspace = await ctx.db.get("workspaces", args.workspaceId);
    if (!workspace) fail("NOT_FOUND", "Workspace not found");
    if (workspace.status === args.status) return null;
    const reason =
      args.status === "suspended"
        ? requireText(args.reason ?? "", "Suspension reason", 300)
        : optionalText(args.reason, "Restoration note", 300);
    await ctx.db.patch("workspaces", workspace._id, {
      status: args.status,
      updatedAt: new Date().toISOString(),
    });
    await writePlatformLog(
      ctx,
      admin.email,
      workspace,
      args.status === "suspended"
        ? "workspace.suspended"
        : "workspace.restored",
      reason,
    );
    return null;
  },
});

export const listAuditLog = query({
  args: {
    paginationOpts: paginationOptsValidator,
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    await requirePlatformAdmin(ctx);
    const workspaceId = args.workspaceId;
    const rows = workspaceId
      ? ctx.db
          .query("platformAdminLogs")
          .withIndex("by_workspaceId_and_createdAt", (q) =>
            q.eq("workspaceId", workspaceId),
          )
      : ctx.db.query("platformAdminLogs");
    return await rows.order("desc").paginate(args.paginationOpts);
  },
});
