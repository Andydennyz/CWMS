import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { mutation } from "../_generated/server";
import { requirePermission } from "../lib/access";
import { diffFields, logAudit } from "../lib/audit";
import { countCustomer } from "../lib/counters";
import {
  assertBranch,
  assertPhonesFree,
  cleanCustomer,
  customerFields,
  registerCustomer,
} from "../lib/customers";
import { fail } from "../lib/errors";
import { customerStatus } from "../schema/customers";

const AUDIT_LABELS = {
  fullName: "Name",
  phone: "Phone",
  altPhone: "Alternative phone",
  email: "Email",
  address: "Address",
  latitude: "Latitude",
  longitude: "Longitude",
  category: "Category",
  preferredChannel: "Preferred channel",
  status: "Status",
  notes: "Notes",
};

export const create = mutation({
  args: { customer: customerFields },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "customers.manage");
    return await registerCustomer(ctx, staff, args.customer);
  },
});

export const update = mutation({
  args: { customerId: v.id("customers"), customer: customerFields },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "customers.manage");
    const existing = await ctx.db.get("customers", args.customerId);
    if (!existing) fail("NOT_FOUND", "Customer not found");
    const fields = cleanCustomer(args.customer);
    // Keeping the current home branch is fine; moving one needs access to the target.
    if (fields.branchId !== existing.branchId) await assertBranch(ctx, staff, fields.branchId);
    await assertPhonesFree(
      ctx,
      [fields.phoneNormalized, fields.altPhoneNormalized],
      existing._id,
    );

    const changes = diffFields<Record<string, unknown>>(existing, fields, AUDIT_LABELS);
    if (fields.branchId !== existing.branchId) {
      const from = await ctx.db.get("branches", existing.branchId);
      const to = await ctx.db.get("branches", fields.branchId);
      changes.push({ field: "Branch", before: from?.name, after: to?.name });
    }
    if (changes.length === 0) return null;

    await ctx.db.patch("customers", existing._id, fields);
    if (fields.branchId !== existing.branchId || fields.category !== existing.category) {
      await countCustomer(ctx, existing, -1);
      await countCustomer(ctx, { ...existing, ...fields }, 1);
    }
    await logAudit(ctx, staff, {
      action: "customer.updated",
      entityType: "customer",
      entityId: existing._id,
      summary: `Updated ${fields.fullName} (${existing.number})`,
      changes,
      branchId: fields.branchId,
    });
    return null;
  },
});

export const setStatus = mutation({
  args: { customerIds: v.array(v.id("customers")), status: customerStatus },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "customers.manage");
    if (args.customerIds.length > 100) fail("BAD_REQUEST", "Select up to 100 customers");
    let updated = 0;
    for (const customerId of args.customerIds) {
      const customer = await ctx.db.get("customers", customerId);
      if (!customer || customer.status === args.status) continue;
      await ctx.db.patch("customers", customerId, { status: args.status });
      await logAudit(ctx, staff, {
        action: "customer.updated",
        entityType: "customer",
        entityId: customerId,
        summary: `Changed status of ${customer.fullName} (${customer.number})`,
        changes: [{ field: "Status", before: customer.status, after: args.status }],
        branchId: customer.branchId,
      });
      updated += 1;
    }
    return updated;
  },
});

/** A mutation rather than a query so that every export lands in the audit log. */
export const exportPage = mutation({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "customers.export");
    if (args.paginationOpts.cursor === null) {
      await logAudit(ctx, staff, {
        action: "customer.exported",
        entityType: "business",
        entityId: "business",
        summary: "Exported the customer list",
        branchId: staff.employee.branchId,
      });
    }
    return await ctx.db.query("customers").order("desc").paginate(args.paginationOpts);
  },
});
