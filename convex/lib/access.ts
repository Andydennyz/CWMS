import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { effectivePermissions, type Permission } from "../shared/permissions";
import { fail } from "./errors";

export type Staff = {
  user: Doc<"users">;
  employee: Doc<"employees">;
  role: Doc<"roles">;
  permissions: Permission[];
  workspaceBranchIds: Id<"branches">[];
};

export async function getUser(ctx: QueryCtx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_token", (q) =>
      q.eq("tokenIdentifier", identity.tokenIdentifier),
    )
    .unique();
}

export async function requireUser(ctx: QueryCtx): Promise<Doc<"users">> {
  const user = await getUser(ctx);
  if (!user) fail("UNAUTHENTICATED", "Please sign in");
  return user;
}

/** Every staff-only function starts here: identity, active employment, role. */
export async function requireStaff(ctx: QueryCtx): Promise<Staff> {
  const user = await requireUser(ctx);
  const employee = await ctx.db
    .query("employees")
    .withIndex("by_userId", (q) => q.eq("userId", user._id))
    .unique();
  if (!employee || employee.status !== "active") {
    fail("FORBIDDEN", "You do not have access to this business");
  }
  if (employee.workspaceId) {
    const workspace = await ctx.db.get("workspaces", employee.workspaceId);
    if (!workspace) {
      fail("FORBIDDEN", "This workspace is suspended or unavailable");
    }
    const subscriptionExpiry = workspace.paidUntilAt ?? workspace.trialEndsAt;
    if (
      workspace.suspensionReason !== "manual" &&
      subscriptionExpiry !== undefined &&
      subscriptionExpiry <= Date.now()
    ) {
      fail("FORBIDDEN", "This workspace subscription has expired");
    }
    if (workspace.status !== "active") {
      fail("FORBIDDEN", "This workspace is suspended or unavailable");
    }
  }
  const role = await ctx.db.get("roles", employee.roleId);
  if (!role) fail("FORBIDDEN", "Your role no longer exists");
  if (employee.workspaceId && role.workspaceId !== employee.workspaceId) {
    fail("FORBIDDEN", "Your role does not belong to this workspace");
  }
  if (employee.workspaceId && employee.branchId) {
    const branch = await ctx.db.get("branches", employee.branchId);
    if (!branch || branch.workspaceId !== employee.workspaceId) {
      fail("FORBIDDEN", "Your branch does not belong to this workspace");
    }
  }
  const workspaceBranches = employee.workspaceId
    ? await ctx.db
        .query("branches")
        .withIndex("by_workspaceId", (q) =>
          q.eq("workspaceId", employee.workspaceId),
        )
        .take(101)
    : await ctx.db.query("branches").take(101);
  if (workspaceBranches.length > 100) {
    fail("FORBIDDEN", "This workspace exceeds the supported branch limit");
  }
  return {
    user,
    employee,
    role,
    permissions: effectivePermissions(role),
    workspaceBranchIds: workspaceBranches.map((branch) => branch._id),
  };
}

export async function requirePermission(
  ctx: QueryCtx,
  permission: Permission,
): Promise<Staff> {
  const staff = await requireStaff(ctx);
  if (!staff.permissions.includes(permission)) {
    fail("FORBIDDEN", "Your role does not allow this");
  }
  return staff;
}

/**
 * The branch a request is limited to. `undefined` means every branch, which only
 * staff with `branches.all` can get.
 */
export function branchScope(
  staff: Staff,
  requested?: Id<"branches">,
): Id<"branches"> | undefined {
  if (requested && !staff.workspaceBranchIds.includes(requested)) {
    fail("FORBIDDEN", "This branch does not belong to your workspace");
  }
  if (staff.permissions.includes("branches.all")) return requested;
  const own = staff.employee.branchId;
  if (!own) fail("FORBIDDEN", "No branch is assigned to you");
  if (requested && requested !== own) {
    fail("FORBIDDEN", "You can only access your own branch");
  }
  return own;
}
