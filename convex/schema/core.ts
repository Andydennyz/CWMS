import { defineTable } from "convex/server";
import { v } from "convex/values";

export const coreTables = {
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.optional(v.string()),
    email: v.optional(v.string()),
  }).index("by_token", ["tokenIdentifier"]),

  // Single row, created by first-run setup.
  businessSettings: defineTable({
    name: v.string(),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    address: v.optional(v.string()),
    currency: v.string(),
    departments: v.array(v.string()),
  }),

  branches: defineTable({
    name: v.string(),
    code: v.string(),
    address: v.optional(v.string()),
    phone: v.optional(v.string()),
    managerId: v.optional(v.id("employees")),
    active: v.boolean(),
  }).index("by_code", ["code"]),

  // Sequences and running totals, so nothing ever counts whole tables.
  counters: defineTable({
    key: v.string(),
    value: v.number(),
  }).index("by_key", ["key"]),

  dailyStats: defineTable({
    metric: v.union(
      v.literal("newCustomers"),
      v.literal("washJobs"),
      v.literal("washCompleted"),
      v.literal("washRevenueCents"),
    ),
    scope: v.string(), // "all" or a branch id
    day: v.string(), // YYYY-MM-DD in Africa/Nairobi
    value: v.number(),
  }).index("by_metric_and_scope_and_day", ["metric", "scope", "day"]),
};
