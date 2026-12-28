import { paginationOptsValidator } from "convex/server";
import { v, type Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, query, type MutationCtx } from "../_generated/server";
import { branchScope, requirePermission, type Staff } from "../lib/access";
import { diffFields, logAudit } from "../lib/audit";
import { nextNumber } from "../lib/counters";
import { fail, optionalText, requireText } from "../lib/errors";
import { employeeStatus } from "../schema/staff";
import { EMAIL_PATTERN } from "../shared/customers";
import { canGrant, effectivePermissions } from "../shared/permissions";
import { isDay } from "../shared/time";

const employeeFields = v.object({
  fullName: v.string(),
  email: v.optional(v.string()),
  phone: v.optional(v.string()),
  roleId: v.id("roles"),
  branchId: v.id("branches"),
  department: v.optional(v.string()),
  employmentDate: v.optional(v.string()),
  status: employeeStatus,
});

export const list = query({
  args: {
    paginationOpts: paginationOptsValidator,
    branchId: v.optional(v.id("branches")),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "staff.view");
    const branchId = branchScope(staff, args.branchId);
    const rows = branchId
      ? ctx.db.query("employees").withIndex("by_branchId", (q) => q.eq("branchId", branchId))
      : staff.employee.workspaceId
        ? ctx.db
            .query("employees")
            .withIndex("by_workspaceId", (q) =>
              q.eq("workspaceId", staff.employee.workspaceId),
            )
        : ctx.db.query("employees");
    const result = await rows.order("desc").paginate(args.paginationOpts);
    return {
      ...result,
      page: await Promise.all(
        result.page.map(async ({ userId, ...employee }) => {
          const role = await ctx.db.get("roles", employee.roleId);
          const branch = employee.branchId
            ? await ctx.db.get("branches", employee.branchId)
            : null;
          return {
            ...employee,
            roleName: role?.name ?? "Unknown role",
            branchName: branch?.name ?? "No branch",
            hasSignedIn: userId !== undefined,
            isSelf: employee._id === staff.employee._id,
            manageable:
              !!role && canGrant(staff.permissions, effectivePermissions(role)),
          };
        }),
      ),
    };
  },
});

async function assertAssignable(
  ctx: MutationCtx,
  staff: Staff,
  roleId: Id<"roles">,
): Promise<Doc<"roles">> {
  const role = await ctx.db.get("roles", roleId);
  if (!role) fail("NOT_FOUND", "Role not found");
  if (staff.employee.workspaceId && role.workspaceId !== staff.employee.workspaceId) {
    fail("NOT_FOUND", "Role not found");
  }
  if (!canGrant(staff.permissions, effectivePermissions(role))) {
    fail("FORBIDDEN", "You cannot manage a role with more access than yours");
  }
  return role;
}

async function cleanEmployee(
  ctx: MutationCtx,
  staff: Staff,
  input: Infer<typeof employeeFields>,
  excludeId?: Id<"employees">,
) {
  const email = optionalText(input.email, "Email")?.toLowerCase();
  if (email) {
    if (!EMAIL_PATTERN.test(email)) fail("BAD_REQUEST", "Enter a valid email address");
    const taken = staff.employee.workspaceId
      ? await ctx.db
          .query("employees")
          .withIndex("by_workspaceId_and_email", (q) =>
            q
              .eq("workspaceId", staff.employee.workspaceId)
              .eq("email", email),
          )
          .take(2)
      : await ctx.db
          .query("employees")
          .withIndex("by_email", (q) => q.eq("email", email))
          .take(2);
    if (taken.some((e) => e._id !== excludeId)) {
      fail("CONFLICT", "Another employee already uses this email");
    }
  }
  if (input.employmentDate && !isDay(input.employmentDate)) {
    fail("BAD_REQUEST", "Enter a valid employment date");
  }
  branchScope(staff, input.branchId);
  if (!(await ctx.db.get("branches", input.branchId))) fail("NOT_FOUND", "Branch not found");
  return {
    fullName: requireText(input.fullName, "Full name", 100),
    email,
    phone: optionalText(input.phone, "Phone number", 30),
    roleId: input.roleId,
    branchId: input.branchId,
    department: optionalText(input.department, "Department", 60),
    employmentDate: input.employmentDate || undefined,
    status: input.status,
  };
}

export const create = mutation({
  args: { employee: employeeFields },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "staff.manage");
    const role = await assertAssignable(ctx, staff, args.employee.roleId);
    const fields = await cleanEmployee(ctx, staff, args.employee);
    const number = await nextNumber(ctx, "EMP", staff.employee.workspaceId);
    const employeeId = await ctx.db.insert("employees", {
      ...fields,
      workspaceId: staff.employee.workspaceId,
      number,
    });
    await logAudit(ctx, staff, {
      action: "employee.created",
      entityType: "employee",
      entityId: employeeId,
      summary: `Added ${fields.fullName} (${number}) as ${role.name}`,
      branchId: fields.branchId,
    });
    return employeeId;
  },
});

export const update = mutation({
  args: { employeeId: v.id("employees"), employee: employeeFields },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "staff.manage");
    const existing = await ctx.db.get("employees", args.employeeId);
    if (!existing) fail("NOT_FOUND", "Employee not found");
    if (
      staff.employee.workspaceId &&
      existing.workspaceId !== staff.employee.workspaceId
    ) {
      fail("NOT_FOUND", "Employee not found");
    }
    // Both the current record and the requested changes must be within reach.
    if (!existing.branchId) fail("FORBIDDEN", "This employee has no branch");
    branchScope(staff, existing.branchId);
    const previousRole = await assertAssignable(ctx, staff, existing.roleId);
    const role = await assertAssignable(ctx, staff, args.employee.roleId);
    const fields = await cleanEmployee(ctx, staff, args.employee, existing._id);

    const isSelf = existing._id === staff.employee._id;
    if (
      isSelf &&
      (fields.roleId !== existing.roleId ||
        fields.status !== existing.status ||
        fields.branchId !== existing.branchId)
    ) {
      fail("FORBIDDEN", "Ask another administrator to change your role, branch or status");
    }
    if (existing.userId && fields.email !== existing.email) {
      fail("BAD_REQUEST", "The email cannot change after the employee has signed in");
    }

    const changes = diffFields<Record<string, unknown>>(existing, fields, {
      fullName: "Name",
      email: "Email",
      phone: "Phone",
      department: "Department",
      employmentDate: "Employment date",
      status: "Status",
    });
    if (fields.roleId !== existing.roleId) {
      changes.push({ field: "Role", before: previousRole.name, after: role.name });
    }
    if (fields.branchId !== existing.branchId) {
      const from = await ctx.db.get("branches", existing.branchId);
      const to = await ctx.db.get("branches", fields.branchId);
      changes.push({ field: "Branch", before: from?.name, after: to?.name });
    }
    if (changes.length === 0) return null;

    await ctx.db.patch("employees", existing._id, fields);
    await logAudit(ctx, staff, {
      action: "employee.updated",
      entityType: "employee",
      entityId: existing._id,
      summary: `Updated ${fields.fullName} (${existing.number})`,
      changes,
      branchId: fields.branchId,
    });
    return null;
  },
});
