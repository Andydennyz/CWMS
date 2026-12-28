import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
  notificationChannelValidator,
  notificationEventValidator,
  notificationStatusValidator,
  notificationTemplateChannelValidator,
  notificationTemplateEventValidator,
} from "../shared/notifications";

export const notificationTables = {
  notificationMessages: defineTable({
    branchId: v.id("branches"),
    customerId: v.id("customers"),
    recipientName: v.string(),
    recipientAddress: v.string(),
    channel: notificationChannelValidator,
    eventKey: notificationEventValidator,
    subject: v.optional(v.string()),
    body: v.string(),
    twilioContentSid: v.optional(v.string()),
    providerVariables: v.optional(v.record(v.string(), v.string())),
    status: notificationStatusValidator,
    attemptCount: v.number(),
    attempts: v.array(
      v.object({
        at: v.string(),
        outcome: v.union(v.literal("sent"), v.literal("failed")),
        error: v.optional(v.string()),
        providerMessageId: v.optional(v.string()),
      }),
    ),
    retryable: v.boolean(),
    lastError: v.optional(v.string()),
    providerMessageId: v.optional(v.string()),
    idempotencyKey: v.optional(v.string()),
    sourceId: v.optional(v.string()),
    createdAt: v.string(),
    sentAt: v.optional(v.string()),
    createdByEmployeeId: v.optional(v.id("employees")),
    createdByName: v.string(),
  })
    .index("by_branchId_and_createdAt", ["branchId", "createdAt"])
    .index("by_idempotencyKey", ["idempotencyKey"])
    .index("by_providerMessageId", ["providerMessageId"]),

  notificationTemplates: defineTable({
    branchId: v.id("branches"),
    eventKey: notificationTemplateEventValidator,
    channel: notificationTemplateChannelValidator,
    subject: v.optional(v.string()),
    body: v.string(),
    twilioContentSid: v.optional(v.string()),
    enabled: v.boolean(),
    updatedAt: v.string(),
    updatedByEmployeeId: v.id("employees"),
    updatedByName: v.string(),
  }).index("by_branchId_and_eventKey_and_channel", [
    "branchId",
    "eventKey",
    "channel",
  ]),
};
