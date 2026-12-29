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
import {
  applyManualExtension,
  applyPaidPeriod,
  SUBSCRIPTION_PRICE_CENTS,
} from "./subscriptions";

const PLATFORM_ADMIN_EMAILS = new Set([
  "andywesonga@gmail.com",
  "andywesonga43@gmail.com",
]);

type AuthIdentity = {
  email?: string;
  emailVerified?: boolean;
};

function platformAdminEmail(identity: AuthIdentity | null): string | null {
  if (!identity || identity.emailVerified !== true || !identity.email)
    return null;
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
        .withIndex("by_workspaceId", (q) => q.eq("workspaceId", workspace._id))
        .first(),
      ctx.db
        .query("branches")
        .withIndex("by_workspaceId", (q) => q.eq("workspaceId", workspace._id))
        .take(100),
    ]);
    return { ...workspace, business, branches };
  },
});

export const getWorkspaceSummary = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requirePlatformAdmin(ctx);
    if (!(await ctx.db.get("workspaces", args.workspaceId))) {
      fail("NOT_FOUND", "Workspace not found");
    }

    const [branches, employees, customers, washJobs, carpetOrders, auditLogs] =
      await Promise.all([
        ctx.db
          .query("branches")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", args.workspaceId),
          )
          .take(5001),
        ctx.db
          .query("employees")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", args.workspaceId),
          )
          .take(5001),
        ctx.db
          .query("customers")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", args.workspaceId),
          )
          .take(5001),
        ctx.db
          .query("washJobs")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", args.workspaceId),
          )
          .take(5001),
        ctx.db
          .query("carpetOrders")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", args.workspaceId),
          )
          .take(5001),
        ctx.db
          .query("auditLogs")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", args.workspaceId),
          )
          .take(5001),
      ]);

    const activeEmployees = employees.filter(
      (employee) => employee.status === "active",
    ).length;
    return {
      branches: branches.length,
      employees: employees.length,
      activeEmployees,
      customers: customers.length,
      washJobs: washJobs.length,
      carpetOrders: carpetOrders.length,
      auditLogs: auditLogs.length,
      sampled: [
        branches,
        employees,
        customers,
        washJobs,
        carpetOrders,
        auditLogs,
      ].some((rows) => rows.length > 5000),
    };
  },
});

export const listWorkspaceEmployees = query({
  args: {
    workspaceId: v.id("workspaces"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    await requirePlatformAdmin(ctx);
    if (!(await ctx.db.get("workspaces", args.workspaceId))) {
      fail("NOT_FOUND", "Workspace not found");
    }
    const page = await ctx.db
      .query("employees")
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", args.workspaceId))
      .order("desc")
      .paginate(args.paginationOpts);
    return {
      ...page,
      page: await Promise.all(
        page.page.map(async (employee) => ({
          ...employee,
          role: await ctx.db.get("roles", employee.roleId),
          branch: employee.branchId
            ? await ctx.db.get("branches", employee.branchId)
            : null,
        })),
      ),
    };
  },
});

export const getTenantIsolationAudit = query({
  args: {},
  handler: async (ctx) => {
    await requirePlatformAdmin(ctx);
    const workspaces = await ctx.db.query("workspaces").take(5001);
    const workspaceIds = new Set(workspaces.map((workspace) => workspace._id));
    const directTables: (
      | "businessSettings"
      | "branches"
      | "roles"
      | "employees"
      | "customers"
      | "counters"
      | "dailyStats"
      | "auditLogs"
      | "billingSettings"
      | "vehicles"
      | "washServices"
      | "washBays"
      | "washSettings"
      | "washCommissionRates"
      | "washJobs"
      | "washWork"
      | "carpetOrders"
      | "carpets"
    )[] = [
      "businessSettings",
      "branches",
      "roles",
      "employees",
      "customers",
      "counters",
      "dailyStats",
      "auditLogs",
      "billingSettings",
      "vehicles",
      "washServices",
      "washBays",
      "washSettings",
      "washCommissionRates",
      "washJobs",
      "washWork",
      "carpetOrders",
      "carpets",
    ];

    if (workspaces.length === 0) {
      const legacyTables = (
        await Promise.all(
          directTables.map(async (table) => ({
            table,
            hasRecords: (await ctx.db.query(table).take(1)).length > 0,
          })),
        )
      )
        .filter((entry) => entry.hasRecords)
        .map((entry) => entry.table);
      return {
        checkedAt: new Date().toISOString(),
        workspaceCount: 0,
        workspaceCountIsSampled: false,
        migrationRequired: legacyTables.length > 0,
        legacyTables,
        direct: {},
        branchOwnershipIssues: 0,
        employeeRelationshipIssues: 0,
        customerRelationshipIssues: 0,
        issues: [],
        status: legacyTables.length > 0 ? "migration-required" : "healthy",
      };
    }

    const issues: Array<{
      table: string;
      recordId: string;
      issue: string;
    }> = [];

    const checkWorkspaceId = async (
      table:
        | "businessSettings"
        | "branches"
        | "roles"
        | "employees"
        | "customers"
        | "counters"
        | "dailyStats"
        | "auditLogs"
        | "billingSettings"
        | "vehicles"
        | "washServices"
        | "washBays"
        | "washSettings"
        | "washCommissionRates"
        | "washJobs"
        | "washWork"
        | "carpetOrders"
        | "carpets",
    ) => {
      const rows = await ctx.db.query(table).take(501);
      let missing = 0;
      let unknown = 0;
      for (const row of rows) {
        const rowWorkspaceId =
          "workspaceId" in row ? row.workspaceId : undefined;
        if (!rowWorkspaceId) {
          missing += 1;
          if (issues.length < 100) {
            issues.push({
              table,
              recordId: row._id,
              issue: "missing workspaceId",
            });
          }
        } else if (!workspaceIds.has(rowWorkspaceId)) {
          unknown += 1;
          if (issues.length < 100) {
            issues.push({
              table,
              recordId: row._id,
              issue: "workspaceId references a missing workspace",
            });
          }
        }
      }
      return { missing, unknown, sampled: rows.length };
    };

    const direct: Record<
      string,
      { missing: number; unknown: number; sampled: number }
    > = {};
    for (const table of directTables) {
      direct[table] = await checkWorkspaceId(table);
    }

    const branches = await ctx.db.query("branches").take(501);
    let branchOwnershipIssues = 0;
    for (const branch of branches) {
      if (
        !branch.workspaceId ||
        (branch.workspaceId && !workspaceIds.has(branch.workspaceId))
      ) {
        branchOwnershipIssues += 1;
      }
    }

    const employees = await ctx.db.query("employees").take(501);
    let employeeRelationshipIssues = 0;
    for (const employee of employees) {
      if (employee.workspaceId) {
        const role = await ctx.db.get("roles", employee.roleId);
        if (!role || role.workspaceId !== employee.workspaceId) {
          employeeRelationshipIssues += 1;
          if (issues.length < 100) {
            issues.push({
              table: "employees",
              recordId: employee._id,
              issue: "role is missing or belongs to another workspace",
            });
          }
        }
        if (employee.branchId) {
          const branch = await ctx.db.get("branches", employee.branchId);
          if (!branch || branch.workspaceId !== employee.workspaceId) {
            employeeRelationshipIssues += 1;
            if (issues.length < 100) {
              issues.push({
                table: "employees",
                recordId: employee._id,
                issue: "branch is missing or belongs to another workspace",
              });
            }
          }
        }
      }
    }

    const customers = await ctx.db.query("customers").take(501);
    let customerRelationshipIssues = 0;
    for (const customer of customers) {
      if (customer.workspaceId) {
        const branch = await ctx.db.get("branches", customer.branchId);
        if (!branch || branch.workspaceId !== customer.workspaceId) {
          customerRelationshipIssues += 1;
          if (issues.length < 100) {
            issues.push({
              table: "customers",
              recordId: customer._id,
              issue: "branch is missing or belongs to another workspace",
            });
          }
        }
      }
    }

    return {
      checkedAt: new Date().toISOString(),
      workspaceCount: workspaces.length,
      workspaceCountIsSampled: workspaces.length > 5000,
      migrationRequired: false,
      legacyTables: [],
      direct,
      branchOwnershipIssues,
      employeeRelationshipIssues,
      customerRelationshipIssues,
      issues,
      status:
        branchOwnershipIssues === 0 &&
        employeeRelationshipIssues === 0 &&
        customerRelationshipIssues === 0 &&
        Object.values(direct).every(
          (count) => count.missing === 0 && count.unknown === 0,
        )
          ? "healthy"
          : "attention-required",
    };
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
      .withIndex("by_workspaceId", (q) => q.eq("workspaceId", args.workspaceId))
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
    const ownerEmail = requireText(
      args.ownerEmail,
      "Owner email",
      254,
    ).toLowerCase();
    if (!EMAIL_PATTERN.test(ownerEmail)) {
      fail("BAD_REQUEST", "Enter a valid owner email address");
    }
    if (!CURRENCIES.some((currency) => currency === args.currency)) {
      fail("BAD_REQUEST", "Unsupported currency");
    }
    const businessEmail = optionalText(
      args.email,
      "Business email",
      254,
    )?.toLowerCase();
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
    const branchCode = requireText(
      args.branchCode,
      "Branch code",
      8,
    ).toUpperCase();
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
    if (args.status === "active") {
      const expiry = workspace.paidUntilAt ?? workspace.trialEndsAt;
      if (expiry !== undefined && expiry <= Date.now()) {
        fail(
          "CONFLICT",
          "An expired workspace must be renewed or extended before it can be restored",
        );
      }
    }
    await ctx.db.patch("workspaces", workspace._id, {
      status: args.status,
      suspensionReason: args.status === "suspended" ? "manual" : undefined,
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

export const extendWorkspaceSubscription = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    days: v.number(),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const admin = await requirePlatformAdmin(ctx);
    const workspace = await ctx.db.get("workspaces", args.workspaceId);
    if (!workspace) fail("NOT_FOUND", "Workspace not found");
    const reason = optionalText(args.reason, "Extension note", 300);
    const paidUntilAt = await applyManualExtension(ctx, workspace, args.days);
    await writePlatformLog(
      ctx,
      admin.email,
      workspace,
      "workspace.subscription_extended",
      `${args.days} days${reason ? `: ${reason}` : ""}`,
    );
    return { paidUntilAt };
  },
});

export const confirmWorkspacePayment = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    amountCents: v.number(),
    reference: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const admin = await requirePlatformAdmin(ctx);
    const workspace = await ctx.db.get("workspaces", args.workspaceId);
    if (!workspace) fail("NOT_FOUND", "Workspace not found");
    if (args.amountCents !== SUBSCRIPTION_PRICE_CENTS) {
      fail("BAD_REQUEST", "The renewal payment must be KSh 400");
    }
    const reference = requireText(args.reference, "Payment reference", 30)
      .toUpperCase()
      .replace(/\s/g, "");
    const existing = await ctx.db
      .query("workspaceSubscriptionPayments")
      .withIndex("by_reference", (q) => q.eq("reference", reference))
      .first();
    const billingDuplicate = await ctx.db
      .query("billingPayments")
      .withIndex("by_referenceKey", (q) =>
        q.eq("referenceKey", `mpesa:${reference}`),
      )
      .first();
    const washDuplicate = await ctx.db
      .query("payments")
      .withIndex("by_referenceKey", (q) =>
        q.eq("referenceKey", `mpesa:${reference}`),
      )
      .first();
    if (existing || billingDuplicate || washDuplicate) {
      fail("CONFLICT", "This payment reference has already been recorded");
    }

    const note = optionalText(args.note, "Payment note", 300);
    const createdAt = new Date().toISOString();
    await ctx.db.insert("workspaceSubscriptionPayments", {
      workspaceId: workspace._id,
      amountCents: SUBSCRIPTION_PRICE_CENTS,
      method: "manual",
      status: "succeeded",
      initiatedByEmail: admin.email,
      confirmedByEmail: admin.email,
      reference,
      resultDescription: note ?? "Payment confirmed by platform administrator",
      createdAt,
      completedAt: createdAt,
    });
    const paidUntilAt = await applyPaidPeriod(ctx, workspace);
    await writePlatformLog(
      ctx,
      admin.email,
      workspace,
      "workspace.payment_confirmed",
      `KSh 400 · ${reference}${note ? ` · ${note}` : ""}`,
    );
    return { paidUntilAt };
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
