import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { requirePermission } from "../lib/access";
import { diffFields, logAudit } from "../lib/audit";
import { fail, optionalText, requireText } from "../lib/errors";
import { CURRENCIES, EMAIL_PATTERN } from "../shared/customers";

export const get = query({
  args: {},
  handler: async (ctx) => {
    const staff = await requirePermission(ctx, "settings.manage");
    return staff.employee.workspaceId
      ? await ctx.db
          .query("businessSettings")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", staff.employee.workspaceId),
          )
          .first()
      : await ctx.db.query("businessSettings").first();
  },
});

export const update = mutation({
  args: {
    name: v.string(),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    address: v.optional(v.string()),
    currency: v.string(),
    departments: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "settings.manage");
    const existing = staff.employee.workspaceId
      ? await ctx.db
          .query("businessSettings")
          .withIndex("by_workspaceId", (q) =>
            q.eq("workspaceId", staff.employee.workspaceId),
          )
          .first()
      : await ctx.db.query("businessSettings").first();
    if (!existing) fail("NOT_FOUND", "Business is not set up");

    const email = optionalText(args.email, "Email");
    if (email && !EMAIL_PATTERN.test(email)) fail("BAD_REQUEST", "Enter a valid email address");
    if (!CURRENCIES.some((c) => c === args.currency)) fail("BAD_REQUEST", "Unsupported currency");
    const departments = [
      ...new Set(args.departments.map((d) => d.trim()).filter((d) => d.length > 0)),
    ];
    if (departments.length > 30 || departments.some((d) => d.length > 60)) {
      fail("BAD_REQUEST", "Use up to 30 short department names");
    }
    const fields = {
      name: requireText(args.name, "Business name"),
      phone: optionalText(args.phone, "Phone", 30),
      email,
      address: optionalText(args.address, "Address", 300),
      currency: args.currency,
      departments,
    };
    const changes = diffFields<Record<string, unknown>>(existing, fields, {
      name: "Business name",
      phone: "Phone",
      email: "Email",
      address: "Address",
      currency: "Currency",
      departments: "Departments",
    });
    if (changes.length === 0) return null;
    await ctx.db.patch("businessSettings", existing._id, fields);
    await logAudit(ctx, staff, {
      action: "business.updated",
      entityType: "business",
      entityId: "business",
      summary: "Updated business settings",
      changes,
    });
    return null;
  },
});
