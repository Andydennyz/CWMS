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
    trialStartedAt: v.optional(v.number()),
    trialEndsAt: v.optional(v.number()),
    paidUntilAt: v.optional(v.number()),
    subscriptionStatus: v.optional(
      v.union(v.literal("trial"), v.literal("active"), v.literal("expired")),
    ),
    suspensionReason: v.optional(
      v.union(
        v.literal("manual"),
        v.literal("trial_expired"),
        v.literal("subscription_expired"),
      ),
    ),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.optional(v.id("users")),
  })
    .index("by_slug", ["slug"])
    .index("by_status", ["status"])
    .index("by_subscriptionStatus", ["subscriptionStatus"]),

  platformAdminLogs: defineTable({
    actorEmail: v.string(),
    workspaceId: v.id("workspaces"),
    workspaceName: v.string(),
    action: v.union(
      v.literal("workspace.created"),
      v.literal("workspace.suspended"),
      v.literal("workspace.restored"),
      v.literal("workspace.trial_expired"),
      v.literal("workspace.subscription_expired"),
      v.literal("workspace.subscription_extended"),
      v.literal("workspace.payment_confirmed"),
    ),
    reason: v.optional(v.string()),
    createdAt: v.string(),
  })
    .index("by_createdAt", ["createdAt"])
    .index("by_workspaceId_and_createdAt", ["workspaceId", "createdAt"]),

  workspaceSubscriptionPayments: defineTable({
    workspaceId: v.id("workspaces"),
    amountCents: v.number(),
    method: v.union(v.literal("mpesa"), v.literal("manual")),
    status: v.union(
      v.literal("pending"),
      v.literal("succeeded"),
      v.literal("failed"),
    ),
    initiatedByEmail: v.string(),
    phone: v.optional(v.string()),
    checkoutRequestId: v.optional(v.string()),
    receipt: v.optional(v.string()),
    reference: v.optional(v.string()),
    confirmedByEmail: v.optional(v.string()),
    resultDescription: v.optional(v.string()),
    createdAt: v.string(),
    completedAt: v.optional(v.string()),
  })
    .index("by_workspaceId_and_createdAt", ["workspaceId", "createdAt"])
    .index("by_checkoutRequestId", ["checkoutRequestId"])
    .index("by_reference", ["reference"]),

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
