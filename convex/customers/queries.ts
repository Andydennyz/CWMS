import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { query, type QueryCtx } from "../_generated/server";
import { requirePermission } from "../lib/access";
import { customerCategory, customerStatus } from "../schema/customers";
import { EMAIL_PATTERN, type CustomerCategory, type CustomerStatus } from "../shared/customers";
import { isValidPhone, normalizePhone, phoneSearchPrefix } from "../shared/phone";

type ListFilter = {
  category?: CustomerCategory;
  status?: CustomerStatus;
  sort: "newest" | "oldest" | "name";
};

/** Each filter and sort combination has its own index, so pages are never post-filtered. */
function filteredCustomers(ctx: QueryCtx, { category, status, sort }: ListFilter) {
  const table = ctx.db.query("customers");
  const byName = sort === "name";
  const direction = sort === "newest" ? "desc" : "asc";

  if (category && status) {
    const index = byName ? "by_category_and_status_and_sortName" : "by_category_and_status";
    return table
      .withIndex(index, (q) => q.eq("category", category).eq("status", status))
      .order(direction);
  }
  if (category) {
    const index = byName ? "by_category_and_sortName" : "by_category";
    return table.withIndex(index, (q) => q.eq("category", category)).order(direction);
  }
  if (status) {
    const index = byName ? "by_status_and_sortName" : "by_status";
    return table.withIndex(index, (q) => q.eq("status", status)).order(direction);
  }
  if (byName) return table.withIndex("by_sortName").order("asc");
  return table.order(direction);
}

export const list = query({
  args: {
    paginationOpts: paginationOptsValidator,
    category: v.optional(customerCategory),
    status: v.optional(customerStatus),
    sort: v.union(v.literal("newest"), v.literal("oldest"), v.literal("name")),
  },
  handler: async (ctx, { paginationOpts, ...filter }) => {
    await requirePermission(ctx, "customers.view");
    return await filteredCustomers(ctx, filter).paginate(paginationOpts);
  },
});

/** Finds customers by customer ID, phone number or name. */
export const search = query({
  args: { term: v.string() },
  handler: async (ctx, args): Promise<Doc<"customers">[]> => {
    await requirePermission(ctx, "customers.view");
    const term = args.term.trim();
    if (term.length < 2) return [];

    const idMatch = /^cus-?(\d+)$/i.exec(term);
    if (idMatch) {
      const number = `CUS-${idMatch[1].padStart(5, "0")}`;
      return await ctx.db
        .query("customers")
        .withIndex("by_number", (q) => q.eq("number", number))
        .take(1);
    }
    if (/^\+?[\d\s()-]+$/.test(term)) {
      const prefix = phoneSearchPrefix(term);
      if (prefix.length < 3) return [];
      const end = `${prefix}\uffff`;
      const primary = await ctx.db
        .query("customers")
        .withIndex("by_phoneNormalized", (q) =>
          q.gte("phoneNormalized", prefix).lt("phoneNormalized", end),
        )
        .take(15);
      const alternative = await ctx.db
        .query("customers")
        .withIndex("by_altPhoneNormalized", (q) =>
          q.gte("altPhoneNormalized", prefix).lt("altPhoneNormalized", end),
        )
        .take(15);
      const unique = new Map([...primary, ...alternative].map((c) => [c._id, c]));
      return [...unique.values()];
    }
    return await ctx.db
      .query("customers")
      .withSearchIndex("search_name", (q) => q.search("fullName", term))
      .take(20);
  },
});

export const findDuplicates = query({
  args: {
    phone: v.string(),
    email: v.string(),
    fullName: v.string(),
    excludeId: v.optional(v.id("customers")),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, "customers.view");
    const matches = new Map<string, { customer: Doc<"customers">; reason: "phone" | "email" | "name" }>();
    const add = (rows: Doc<"customers">[], reason: "phone" | "email" | "name") => {
      for (const customer of rows) {
        if (customer._id !== args.excludeId && !matches.has(customer._id)) {
          matches.set(customer._id, { customer, reason });
        }
      }
    };

    if (isValidPhone(args.phone)) {
      const phone = normalizePhone(args.phone);
      add(
        await ctx.db
          .query("customers")
          .withIndex("by_phoneNormalized", (q) => q.eq("phoneNormalized", phone))
          .take(3),
        "phone",
      );
      add(
        await ctx.db
          .query("customers")
          .withIndex("by_altPhoneNormalized", (q) => q.eq("altPhoneNormalized", phone))
          .take(3),
        "phone",
      );
    }
    const email = args.email.trim().toLowerCase();
    if (EMAIL_PATTERN.test(email)) {
      add(
        await ctx.db
          .query("customers")
          .withIndex("by_email", (q) => q.eq("email", email))
          .take(3),
        "email",
      );
    }
    const name = args.fullName.trim().toLowerCase();
    if (name.length >= 4) {
      add(
        await ctx.db
          .query("customers")
          .withIndex("by_sortName", (q) => q.eq("sortName", name))
          .take(3),
        "name",
      );
    }
    return [...matches.values()].map(({ customer, reason }) => ({
      _id: customer._id,
      number: customer.number,
      fullName: customer.fullName,
      phone: customer.phone,
      reason,
    }));
  },
});

export const get = query({
  args: { customerId: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, "customers.view");
    const id = ctx.db.normalizeId("customers", args.customerId);
    const customer = id ? await ctx.db.get("customers", id) : null;
    if (!customer) return null;
    const branch = await ctx.db.get("branches", customer.branchId);
    const history = await ctx.db
      .query("auditLogs")
      .withIndex("by_entityType_and_entityId", (q) =>
        q.eq("entityType", "customer").eq("entityId", customer._id),
      )
      .order("desc")
      .take(50);
    return { customer, branchName: branch?.name ?? "Unknown branch", history };
  },
});
