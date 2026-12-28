import { defineTable } from "convex/server";
import { v } from "convex/values";

export const paymentMethod = v.union(
  v.literal("cash"),
  v.literal("mpesa"),
  v.literal("bank"),
  v.literal("card"),
);

export const paymentTables = {
  // Posted rows are reversed, never edited or deleted.
  payments: defineTable({
    number: v.string(),
    branchId: v.id("branches"),
    customerId: v.id("customers"),
    washJobId: v.id("washJobs"),
    amountCents: v.number(),
    method: paymentMethod,
    reference: v.optional(v.string()),
    referenceKey: v.optional(v.string()), // method + reference, to block reuse
    receivedByName: v.string(),
    receivedAt: v.string(),
    day: v.string(), // YYYY-MM-DD in Africa/Nairobi
    status: v.union(v.literal("posted"), v.literal("reversed")),
    reversedReason: v.optional(v.string()),
    reversedByName: v.optional(v.string()),
    reversedAt: v.optional(v.string()),
  })
    .index("by_washJobId", ["washJobId"])
    .index("by_branchId_and_receivedAt", ["branchId", "receivedAt"])
    .index("by_branchId_and_reversedAt", ["branchId", "reversedAt"])
    .index("by_referenceKey", ["referenceKey"]),
};
