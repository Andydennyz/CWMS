import { defineTable } from "convex/server";
import { v } from "convex/values";

export const auditChange = v.object({
  field: v.string(),
  before: v.optional(v.string()),
  after: v.optional(v.string()),
});

export const auditTables = {
  // Append only: no function updates or deletes these rows.
  auditLogs: defineTable({
    workspaceId: v.optional(v.id("workspaces")),
    actorUserId: v.id("users"),
    actorName: v.string(),
    action: v.string(),
    entityType: v.string(),
    entityId: v.string(),
    summary: v.string(),
    changes: v.optional(v.array(auditChange)),
    branchId: v.optional(v.id("branches")),
    at: v.string(),
  })
    .index("by_entityType_and_entityId", ["entityType", "entityId"])
    .index("by_branchId", ["branchId"])
    .index("by_workspaceId", ["workspaceId"]),
};
