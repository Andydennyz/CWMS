import { defineTable } from "convex/server";
import { v } from "convex/values";

export const customerCategory = v.union(
  v.literal("individual"),
  v.literal("corporate"),
  v.literal("fleet"),
  v.literal("residential"),
  v.literal("commercial"),
  v.literal("vip"),
  v.literal("walk_in"),
);

export const customerStatus = v.union(
  v.literal("active"),
  v.literal("inactive"),
  v.literal("blocked"),
);

export const contactChannel = v.union(
  v.literal("phone"),
  v.literal("sms"),
  v.literal("whatsapp"),
  v.literal("email"),
);

export const customerTables = {
  // Shared by every branch so one person never gets two records.
  customers: defineTable({
    workspaceId: v.optional(v.id("workspaces")),
    number: v.string(),
    fullName: v.string(),
    sortName: v.string(),
    phone: v.string(),
    phoneNormalized: v.string(),
    altPhone: v.optional(v.string()),
    altPhoneNormalized: v.optional(v.string()),
    email: v.optional(v.string()),
    address: v.optional(v.string()),
    latitude: v.optional(v.number()),
    longitude: v.optional(v.number()),
    category: customerCategory,
    preferredChannel: contactChannel,
    messageConsentChannel: v.optional(
      v.union(v.literal("sms"), v.literal("whatsapp"), v.literal("email")),
    ),
    messageConsentAt: v.optional(v.string()),
    messageConsentByUserId: v.optional(v.id("users")),
    status: customerStatus,
    notes: v.optional(v.string()),
    branchId: v.id("branches"),
    registeredAt: v.string(),
  })
    .index("by_number", ["number"])
    .index("by_phoneNormalized", ["phoneNormalized"])
    .index("by_altPhoneNormalized", ["altPhoneNormalized"])
    .index("by_email", ["email"])
    .index("by_sortName", ["sortName"])
    // General CRM listing uses registration-time ordering.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_workspaceId", ["workspaceId"])
    .index("by_workspaceId_and_number", ["workspaceId", "number"])
    .index("by_workspaceId_and_phoneNormalized", ["workspaceId", "phoneNormalized"])
    .index("by_workspaceId_and_altPhoneNormalized", [
      "workspaceId",
      "altPhoneNormalized",
    ])
    .index("by_workspaceId_and_email", ["workspaceId", "email"])
    .index("by_workspaceId_and_sortName", ["workspaceId", "sortName"])
    // Category filters retain registration-time ordering.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_workspaceId_and_category", ["workspaceId", "category"])
    .index("by_workspaceId_and_category_and_sortName", [
      "workspaceId",
      "category",
      "sortName",
    ])
    // Status filters retain registration-time ordering.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_workspaceId_and_status", ["workspaceId", "status"])
    .index("by_workspaceId_and_status_and_sortName", [
      "workspaceId",
      "status",
      "sortName",
    ])
    // Combined filters retain registration-time ordering.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_workspaceId_and_category_and_status", [
      "workspaceId",
      "category",
      "status",
    ])
    .index("by_workspaceId_and_category_and_status_and_sortName", [
      "workspaceId",
      "category",
      "status",
      "sortName",
    ])
    // The shorter indexes are kept on purpose: they order by registration date,
    // while the `sortName` ones order alphabetically.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_category", ["category"])
    .index("by_category_and_sortName", ["category", "sortName"])
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_status", ["status"])
    .index("by_status_and_sortName", ["status", "sortName"])
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_category_and_status", ["category", "status"])
    .index("by_category_and_status_and_sortName", [
      "category",
      "status",
      "sortName",
    ])
    .index("by_branchId_and_registeredAt", ["branchId", "registeredAt"])
    // Keep creation-time ordering for branch-scoped customer lists.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_branchId", ["branchId"])
    .searchIndex("search_name", {
      searchField: "fullName",
      filterFields: ["workspaceId"],
    }),
};
