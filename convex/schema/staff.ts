import { defineTable } from "convex/server";
import { v } from "convex/values";

export const employeeStatus = v.union(v.literal("active"), v.literal("suspended"));

export const staffTables = {
  roles: defineTable({
    key: v.string(),
    name: v.string(),
    fullAccess: v.boolean(),
    system: v.boolean(),
    permissions: v.array(v.string()),
  }).index("by_key", ["key"]),

  employees: defineTable({
    number: v.string(),
    fullName: v.string(),
    email: v.optional(v.string()), // lowercase; used to match sign-in invitations
    phone: v.optional(v.string()),
    roleId: v.id("roles"),
    branchId: v.optional(v.id("branches")),
    department: v.optional(v.string()),
    employmentDate: v.optional(v.string()), // YYYY-MM-DD
    status: employeeStatus,
    userId: v.optional(v.id("users")),
  })
    .index("by_userId", ["userId"])
    .index("by_email", ["email"])
    .index("by_roleId", ["roleId"])
    .index("by_branchId", ["branchId"])
    .index("by_status", ["status"]),
};
