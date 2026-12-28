import { defineTable } from "convex/server";
import { v } from "convex/values";

export const coreTables = {
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.optional(v.string()),
    email: v.optional(v.string()),
  }).index("by_token", ["tokenIdentifier"]),

  workspaces: defineTable({
    name: v.string(),
    slug: v.string(),
    ownerEmail: v.optional(v.string()),
    status: v.union(v.literal("active"), v.literal("suspended")),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.optional(v.id("users")),
  })
    .index("by_slug", ["slug"])
    .index("by_status", ["status"]),

  platformAdminLogs: defineTable({
    actorEmail: v.string(),
    workspaceId: v.id("workspaces"),
    workspaceName: v.string(),
    action: v.union(
      v.literal("workspace.created"),
      v.literal("workspace.suspended"),
      v.literal("workspace.restored"),
    ),
    reason: v.optional(v.string()),
    createdAt: v.string(),
  })
    .index("by_createdAt", ["createdAt"])
    .index("by_workspaceId_and_createdAt", ["workspaceId", "createdAt"]),

  businessSettings: defineTable({
    workspaceId: v.optional(v.id("workspaces")),
    name: v.string(),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    address: v.optional(v.string()),
    currency: v.string(),
    departments: v.array(v.string()),
  }).index("by_workspaceId", ["workspaceId"]),

  branches: defineTable({
    workspaceId: v.optional(v.id("workspaces")),
    name: v.string(),
    code: v.string(),
    address: v.optional(v.string()),
    phone: v.optional(v.string()),
    managerId: v.optional(v.id("employees")),
    active: v.boolean(),
  })
    .index("by_code", ["code"])
    .index("by_workspaceId_and_code", ["workspaceId", "code"])
    // Branch lists preserve creation-time ordering rather than code ordering.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_workspaceId", ["workspaceId"]),

  counters: defineTable({
    workspaceId: v.optional(v.id("workspaces")),
    key: v.string(),
    value: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_workspaceId_and_key", ["workspaceId", "key"])
    // Backfill batches scan a workspace's counters in creation-time order.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_workspaceId", ["workspaceId"]),

  dailyStats: defineTable({
    workspaceId: v.optional(v.id("workspaces")),
    metric: v.union(
      v.literal("newCustomers"),
      v.literal("washJobs"),
      v.literal("washCompleted"),
      v.literal("washRevenueCents"),
    ),
    scope: v.string(), // "all" or a branch id
    day: v.string(), // YYYY-MM-DD in Africa/Nairobi
    value: v.number(),
  })
    .index("by_metric_and_scope_and_day", ["metric", "scope", "day"])
    .index("by_workspaceId_and_metric_and_scope_and_day", [
      "workspaceId",
      "metric",
      "scope",
      "day",
    ])
    // Workspace-wide backfill scans require creation-time ordering.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_workspaceId", ["workspaceId"]),
};
