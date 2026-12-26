import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { effectivePermissions, type Permission } from "../shared/permissions";
import { fail } from "./errors";

export type Staff = {
  user: Doc<"users">;
  employee: Doc<"employees">;
  role: Doc<"roles">;
  permissions: Permission[];
};

export async function getUser(ctx: QueryCtx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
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
  const role = await ctx.db.get("roles", employee.roleId);
  if (!role) fail("FORBIDDEN", "Your role no longer exists");
  return { user, employee, role, permissions: effectivePermissions(role) };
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
  if (staff.permissions.includes("branches.all")) return requested;
  const own = staff.employee.branchId;
  if (!own) fail("FORBIDDEN", "No branch is assigned to you");
  if (requested && requested !== own) {
    fail("FORBIDDEN", "You can only access your own branch");
  }
  return own;
}
