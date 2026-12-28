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
  messageConsentChannel: "Messaging consent",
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
    if (
      staff.employee.workspaceId &&
      existing.workspaceId !== staff.employee.workspaceId
    ) {
      fail("NOT_FOUND", "Customer not found");
    }
    await assertBranch(ctx, staff, existing.branchId);
    const fields = cleanCustomer(args.customer);
    // Keeping the current home branch is fine; moving one needs access to the target.
    if (fields.branchId !== existing.branchId)
      await assertBranch(ctx, staff, fields.branchId);
    await assertPhonesFree(
      ctx,
      [fields.phoneNormalized, fields.altPhoneNormalized],
      staff.employee.workspaceId,
      existing._id,
    );

    const consentChannel =
      args.customer.messageConsent === true
        ? fields.preferredChannel === "phone"
          ? undefined
          : fields.preferredChannel
        : args.customer.messageConsent === false ||
            existing.messageConsentChannel !== fields.preferredChannel
          ? undefined
          : existing.messageConsentChannel;
    const consentAt = consentChannel
      ? consentChannel === existing.messageConsentChannel
        ? (existing.messageConsentAt ?? new Date().toISOString())
        : new Date().toISOString()
      : undefined;
    const consentByUserId = consentChannel
      ? consentChannel === existing.messageConsentChannel
        ? existing.messageConsentByUserId
        : staff.user._id
      : undefined;
    const changes = diffFields<Record<string, unknown>>(
      existing,
      fields,
      AUDIT_LABELS,
    );
    if (existing.messageConsentChannel !== consentChannel) {
      changes.push({
        field: "Messaging consent",
        before: existing.messageConsentChannel ?? "not consented",
        after: consentChannel ?? "not consented",
      });
    }
    if (fields.branchId !== existing.branchId) {
      const from = await ctx.db.get("branches", existing.branchId);
      const to = await ctx.db.get("branches", fields.branchId);
      changes.push({ field: "Branch", before: from?.name, after: to?.name });
    }
    if (changes.length === 0) return null;

    await ctx.db.patch("customers", existing._id, {
      ...fields,
      messageConsentChannel: consentChannel,
      messageConsentAt: consentAt,
      messageConsentByUserId: consentByUserId,
    });
    if (
      fields.branchId !== existing.branchId ||
      fields.category !== existing.category
    ) {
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
    if (args.customerIds.length > 100)
      fail("BAD_REQUEST", "Select up to 100 customers");
    let updated = 0;
    for (const customerId of args.customerIds) {
      const customer = await ctx.db.get("customers", customerId);
      if (!customer || customer.status === args.status) continue;
      if (
        staff.employee.workspaceId &&
        customer.workspaceId !== staff.employee.workspaceId
      ) {
        fail("NOT_FOUND", "Customer not found");
      }
      await assertBranch(ctx, staff, customer.branchId);
      await ctx.db.patch("customers", customerId, { status: args.status });
      await logAudit(ctx, staff, {
        action: "customer.updated",
        entityType: "customer",
        entityId: customerId,
        summary: `Changed status of ${customer.fullName} (${customer.number})`,
        changes: [
          { field: "Status", before: customer.status, after: args.status },
        ],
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
    const rows = staff.employee.workspaceId
      ? ctx.db
          .query("customers")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", staff.employee.workspaceId),
          )
      : ctx.db.query("customers");
    return await rows.order("desc").paginate(args.paginationOpts);
  },
});
