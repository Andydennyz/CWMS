import { v } from "convex/values";
import {
  env,
  httpAction,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { branchScope, requirePermission } from "./lib/access";
import { logAudit } from "./lib/audit";
import { fail, optionalText, requireText } from "./lib/errors";
import {
  DEFAULT_NOTIFICATION_TEMPLATES,
  notificationTemplateChannelValidator,
  notificationTemplateEventValidator,
} from "./shared/notifications";
import { defaultNotificationTemplate } from "./shared/notifications";

const MAX_ATTEMPTS = 3;

class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

function providerError(responseStatus: number, detail: string) {
  const retryable =
    responseStatus === 401 ||
    responseStatus === 403 ||
    responseStatus === 429 ||
    responseStatus >= 500;
  return new ProviderError(
    detail || `Message provider returned HTTP ${responseStatus}`,
    retryable,
  );
}

async function responseJson(
  response: Response,
): Promise<Record<string, unknown>> {
  const body: unknown = await response.json().catch(() => null);
  return typeof body === "object" && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

function twilioCallbackUrl() {
  const url = env.TWILIO_STATUS_CALLBACK_URL;
  if (!url) {
    throw new ProviderError(
      "Configure TWILIO_STATUS_CALLBACK_URL to receive delivery updates",
      true,
    );
  }
  const parsed = new URL(url);
  if (
    parsed.protocol !== "https:" ||
    parsed.pathname !== "/notifications/twilio-status" ||
    parsed.search ||
    parsed.hash
  ) {
    throw new ProviderError(
      "TWILIO_STATUS_CALLBACK_URL must be the HTTPS Convex /notifications/twilio-status endpoint",
      true,
    );
  }
  return url;
}

function twilioConfig() {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN } = env;
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN) {
    throw new ProviderError(
      "Configure TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN in Convex",
      true,
    );
  }
  return {
    accountSid: TWILIO_ACCOUNT_SID,
    authToken: TWILIO_AUTH_TOKEN,
    callbackUrl: twilioCallbackUrl(),
  };
}

function base64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function providerAddress(channel: string, value: string) {
  if (channel === "whatsapp") {
    return value.startsWith("whatsapp:") ? value : `whatsapp:${value}`;
  }
  return value;
}

async function sendWithTwilio(message: {
  _id: Id<"notificationMessages">;
  channel: "sms" | "whatsapp";
  recipientAddress: string;
  body: string;
  twilioContentSid?: string;
  providerVariables?: Record<string, string>;
}) {
  if (message.channel === "sms" && message.body.length > 1600) {
    throw new ProviderError(
      "SMS messages must be 1,600 characters or fewer",
      false,
    );
  }
  const config = twilioConfig();
  const sender =
    message.channel === "sms" ? env.TWILIO_SMS_FROM : env.TWILIO_WHATSAPP_FROM;
  if (!sender) {
    throw new ProviderError(
      `Configure ${message.channel === "sms" ? "TWILIO_SMS_FROM" : "TWILIO_WHATSAPP_FROM"} in Convex`,
      true,
    );
  }

  const form = new URLSearchParams({
    To: providerAddress(message.channel, message.recipientAddress),
    From: providerAddress(message.channel, sender),
    StatusCallback: config.callbackUrl,
  });
  if (message.channel === "whatsapp" && message.twilioContentSid) {
    form.set("ContentSid", message.twilioContentSid);
    if (message.providerVariables) {
      form.set("ContentVariables", JSON.stringify(message.providerVariables));
    }
  } else {
    form.set("Body", message.body);
  }

  let response: Response;
  try {
    response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${config.accountSid}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${btoa(`${config.accountSid}:${config.authToken}`)}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form,
      },
    );
  } catch {
    throw new ProviderError(
      "Twilio request outcome is unknown. Check Twilio before retrying to avoid duplicate messages.",
      false,
    );
  }
  const body = await responseJson(response);
  if (!response.ok) {
    const detail =
      typeof body.message === "string"
        ? body.message.slice(0, 300)
        : `Twilio returned HTTP ${response.status}`;
    throw providerError(response.status, detail);
  }
  if (typeof body.sid !== "string") {
    throw new ProviderError(
      "Twilio accepted the request without returning a message ID. Check Twilio before retrying.",
      false,
    );
  }
  return { providerMessageId: body.sid };
}

async function sendWithResend(message: {
  _id: Id<"notificationMessages">;
  recipientAddress: string;
  subject?: string;
  body: string;
}) {
  const { RESEND_API_KEY, RESEND_FROM_EMAIL } = env;
  if (!RESEND_API_KEY || !RESEND_FROM_EMAIL) {
    throw new ProviderError(
      "Configure RESEND_API_KEY and RESEND_FROM_EMAIL in Convex",
      true,
    );
  }
  if (!message.subject) {
    throw new ProviderError("An email subject is required", false);
  }

  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": String(message._id),
      },
      body: JSON.stringify({
        from: RESEND_FROM_EMAIL,
        to: [message.recipientAddress],
        subject: message.subject,
        text: message.body,
      }),
    });
  } catch {
    throw new ProviderError(
      "Resend request outcome is unknown. Check Resend before retrying to avoid duplicate messages.",
      false,
    );
  }
  const body = await responseJson(response);
  if (!response.ok) {
    const detail =
      typeof body.message === "string"
        ? body.message.slice(0, 300)
        : `Resend returned HTTP ${response.status}`;
    throw providerError(response.status, detail);
  }
  if (typeof body.id !== "string") {
    throw new ProviderError(
      "Resend accepted the request without returning an email ID. Check Resend before retrying.",
      false,
    );
  }
  return { providerMessageId: body.id };
}

export const workspace = query({
  args: { branchId: v.id("branches") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "notifications.view");
    branchScope(staff, args.branchId);
    const branch = await ctx.db.get("branches", args.branchId);
    if (!branch) fail("NOT_FOUND", "Branch not found");

    const [messages, savedTemplates, customers] = await Promise.all([
      ctx.db
        .query("notificationMessages")
        .withIndex("by_branchId_and_createdAt", (q) =>
          q.eq("branchId", args.branchId),
        )
        .order("desc")
        .take(201),
      ctx.db
        .query("notificationTemplates")
        .withIndex("by_branchId_and_eventKey_and_channel", (q) =>
          q.eq("branchId", args.branchId),
        )
        .take(100),
      staff.permissions.includes("notifications.send")
        ? ctx.db
            .query("customers")
            .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
            .order("desc")
            .take(501)
        : Promise.resolve([]),
    ]);

    const templatesByKey = new Map(
      savedTemplates.map((template) => [
        `${template.eventKey}:${template.channel}`,
        template,
      ]),
    );
    const templates = DEFAULT_NOTIFICATION_TEMPLATES.map((defaults) => ({
      ...defaults,
      ...templatesByKey.get(`${defaults.eventKey}:${defaults.channel}`),
      customized: templatesByKey.has(
        `${defaults.eventKey}:${defaults.channel}`,
      ),
    }));

    return {
      branch,
      messages: messages.slice(0, 200),
      messagesTruncated: messages.length > 200,
      templates,
      customers: customers.slice(0, 500).map((customer) => ({
        _id: customer._id,
        fullName: customer.fullName,
        phone: customer.phone,
        email: customer.email,
        status: customer.status,
        preferredChannel: customer.preferredChannel,
        messageConsentChannel: customer.messageConsentChannel,
        messageConsentAt: customer.messageConsentAt,
      })),
      customersTruncated: customers.length > 500,
    };
  },
});

export const saveTemplate = mutation({
  args: {
    branchId: v.id("branches"),
    eventKey: notificationTemplateEventValidator,
    channel: notificationTemplateChannelValidator,
    subject: v.optional(v.string()),
    body: v.string(),
    twilioContentSid: v.optional(v.string()),
    enabled: v.boolean(),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "notifications.manage");
    branchScope(staff, args.branchId);
    const body = requireText(args.body, "Message body", 5000);
    const subject = optionalText(args.subject, "Email subject", 160);
    if (args.channel === "email" && !subject) {
      fail("BAD_REQUEST", "Enter an email subject");
    }
    const contentSid = optionalText(
      args.twilioContentSid,
      "Twilio WhatsApp Content SID",
      80,
    );
    if (
      args.channel === "whatsapp" &&
      contentSid &&
      !/^HX[a-f0-9]{32}$/i.test(contentSid)
    ) {
      fail("BAD_REQUEST", "Enter a valid Twilio WhatsApp Content SID");
    }

    const existing = await ctx.db
      .query("notificationTemplates")
      .withIndex("by_branchId_and_eventKey_and_channel", (q) =>
        q
          .eq("branchId", args.branchId)
          .eq("eventKey", args.eventKey)
          .eq("channel", args.channel),
      )
      .unique();
    const fields = {
      subject: args.channel === "email" ? subject : undefined,
      body,
      twilioContentSid: args.channel === "whatsapp" ? contentSid : undefined,
      enabled: args.enabled,
      updatedAt: new Date().toISOString(),
      updatedByEmployeeId: staff.employee._id,
      updatedByName: staff.employee.fullName,
    };
    if (existing) {
      await ctx.db.patch("notificationTemplates", existing._id, fields);
    } else {
      await ctx.db.insert("notificationTemplates", {
        branchId: args.branchId,
        eventKey: args.eventKey,
        channel: args.channel,
        ...fields,
      });
    }
    await logAudit(ctx, staff, {
      action: "notification.templateUpdated",
      entityType: "branch",
      entityId: args.branchId,
      summary: `Updated ${args.eventKey} ${args.channel} message template`,
      branchId: args.branchId,
    });
    return null;
  },
});

export const sendMessage = mutation({
  args: {
    branchId: v.id("branches"),
    customerId: v.id("customers"),
    channel: v.union(
      v.literal("sms"),
      v.literal("whatsapp"),
      v.literal("email"),
    ),
    subject: v.optional(v.string()),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "notifications.send");
    branchScope(staff, args.branchId);
    const customer = await ctx.db.get("customers", args.customerId);
    if (!customer || customer.branchId !== args.branchId) {
      fail("NOT_FOUND", "Customer not found in this branch");
    }
    if (customer.status !== "active") {
      fail("BAD_REQUEST", "Only active customers can be messaged");
    }
    if (
      customer.messageConsentChannel !== args.channel ||
      customer.preferredChannel !== args.channel ||
      !customer.messageConsentAt
    ) {
      fail(
        "FORBIDDEN",
        "The customer must opt in to this channel before you can send a message",
      );
    }
    const recipientAddress =
      args.channel === "email"
        ? customer.email
        : `+${customer.phoneNormalized}`;
    if (!recipientAddress) {
      fail("BAD_REQUEST", `Customer has no ${args.channel} contact address`);
    }
    const body = requireText(args.body, "Message body", 5000);
    const subject = optionalText(args.subject, "Email subject", 160);
    if (args.channel === "email" && !subject) {
      fail("BAD_REQUEST", "Enter an email subject");
    }
    const messageId = await ctx.db.insert("notificationMessages", {
      branchId: args.branchId,
      customerId: customer._id,
      recipientName: customer.fullName,
      recipientAddress,
      channel: args.channel,
      eventKey: "manual",
      subject: args.channel === "email" ? subject : undefined,
      body,
      status: "queued",
      attemptCount: 0,
      attempts: [],
      retryable: false,
      createdAt: new Date().toISOString(),
      createdByEmployeeId: staff.employee._id,
      createdByName: staff.employee.fullName,
    });
    await logAudit(ctx, staff, {
      action: "notification.messageQueued",
      entityType: "customer",
      entityId: customer._id,
      summary: `Queued a ${args.channel} message for ${customer.fullName}`,
      branchId: args.branchId,
    });
    await ctx.scheduler.runAfter(0, internal.notifications.deliver, {
      messageId,
    });
    return messageId;
  },
});

export const retryMessage = mutation({
  args: { messageId: v.id("notificationMessages") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "notifications.send");
    const message = await ctx.db.get("notificationMessages", args.messageId);
    if (!message) fail("NOT_FOUND", "Message not found");
    branchScope(staff, message.branchId);
    if (
      message.status !== "failed" ||
      !message.retryable ||
      message.attemptCount >= MAX_ATTEMPTS
    ) {
      fail(
        "BAD_REQUEST",
        "This message cannot be retried. Check the provider status and message history.",
      );
    }
    await ctx.db.patch("notificationMessages", message._id, {
      status: "queued",
      retryable: false,
      lastError: undefined,
    });
    await logAudit(ctx, staff, {
      action: "notification.messageRetried",
      entityType: "customer",
      entityId: message.customerId,
      summary: `Retried a ${message.channel} message for ${message.recipientName}`,
      branchId: message.branchId,
    });
    await ctx.scheduler.runAfter(0, internal.notifications.deliver, {
      messageId: message._id,
    });
    return null;
  },
});

export const getForDelivery = internalQuery({
  args: { messageId: v.id("notificationMessages") },
  handler: async (ctx, args) =>
    await ctx.db.get("notificationMessages", args.messageId),
});

export const beginDelivery = internalMutation({
  args: { messageId: v.id("notificationMessages") },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("notificationMessages", args.messageId);
    if (
      !message ||
      message.status !== "queued" ||
      message.attemptCount >= MAX_ATTEMPTS
    ) {
      return null;
    }
    const attemptCount = message.attemptCount + 1;
    await ctx.db.patch("notificationMessages", message._id, {
      status: "sending",
      attemptCount,
      retryable: false,
    });
    return { ...message, status: "sending" as const, attemptCount };
  },
});

export const markSent = internalMutation({
  args: {
    messageId: v.id("notificationMessages"),
    attemptCount: v.number(),
    providerMessageId: v.string(),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("notificationMessages", args.messageId);
    if (
      !message ||
      message.status !== "sending" ||
      message.attemptCount !== args.attemptCount
    ) {
      return null;
    }
    const sentAt = new Date().toISOString();
    await ctx.db.patch("notificationMessages", message._id, {
      status: "sent",
      providerMessageId: args.providerMessageId,
      sentAt,
      retryable: false,
      lastError: undefined,
      attempts: [
        ...message.attempts,
        {
          at: sentAt,
          outcome: "sent" as const,
          providerMessageId: args.providerMessageId,
        },
      ].slice(-MAX_ATTEMPTS),
    });
    return null;
  },
});

export const markFailed = internalMutation({
  args: {
    messageId: v.id("notificationMessages"),
    attemptCount: v.number(),
    error: v.string(),
    retryable: v.boolean(),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("notificationMessages", args.messageId);
    if (
      !message ||
      message.status !== "sending" ||
      message.attemptCount !== args.attemptCount
    ) {
      return null;
    }
    const failedAt = new Date().toISOString();
    await ctx.db.patch("notificationMessages", message._id, {
      status: "failed",
      lastError: args.error.slice(0, 500),
      retryable: args.retryable && args.attemptCount < MAX_ATTEMPTS,
      attempts: [
        ...message.attempts,
        {
          at: failedAt,
          outcome: "failed" as const,
          error: args.error.slice(0, 300),
        },
      ].slice(-MAX_ATTEMPTS),
    });
    return null;
  },
});

export const deliver = internalAction({
  args: { messageId: v.id("notificationMessages") },
  handler: async (ctx, args) => {
    const queued = await ctx.runQuery(
      internal.notifications.getForDelivery,
      args,
    );
    if (!queued || queued.status !== "queued") return null;
    const message = await ctx.runMutation(
      internal.notifications.beginDelivery,
      args,
    );
    if (!message) return null;
    try {
      let result: { providerMessageId: string };
      if (message.channel === "email") {
        result = await sendWithResend(message);
      } else if (message.channel === "sms" || message.channel === "whatsapp") {
        result = await sendWithTwilio({
          ...message,
          channel: message.channel,
        });
      } else {
        throw new ProviderError(
          "This messaging channel is not supported by an outbound provider",
          false,
        );
      }
      await ctx.runMutation(internal.notifications.markSent, {
        messageId: message._id,
        attemptCount: message.attemptCount,
        providerMessageId: result.providerMessageId,
      });
      return null;
    } catch (error) {
      const detail =
        error instanceof Error ? error.message : "Message provider failed";
      await ctx.runMutation(internal.notifications.markFailed, {
        messageId: message._id,
        attemptCount: message.attemptCount,
        error: detail,
        retryable: error instanceof ProviderError && error.retryable,
      });
      return null;
    }
  },
});

async function validTwilioSignature(
  requestUrl: string,
  signature: string | null,
  form: FormData,
) {
  const authToken = env.TWILIO_AUTH_TOKEN;
  const configuredUrl = env.TWILIO_STATUS_CALLBACK_URL;
  if (
    !authToken ||
    !configuredUrl ||
    requestUrl !== configuredUrl ||
    !signature
  ) {
    return false;
  }
  const pairs = [...form.entries()]
    .map(([key, value]) => [key, String(value)] as const)
    .sort(([keyA, valueA], [keyB, valueB]) =>
      keyA === keyB ? valueA.localeCompare(valueB) : keyA.localeCompare(keyB),
    );
  const payload =
    configuredUrl + pairs.map(([key, value]) => `${key}${value}`).join("");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(authToken),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const signatureBytes = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload),
  );
  const expected = base64(new Uint8Array(signatureBytes));
  if (expected.length !== signature.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= expected.charCodeAt(index) ^ signature.charCodeAt(index);
  }
  return difference === 0;
}

export const receiveTwilioStatus = httpAction(async (ctx, request) => {
  const form = await request.formData();
  const isValid = await validTwilioSignature(
    request.url,
    request.headers.get("X-Twilio-Signature"),
    form,
  );
  if (!isValid) return new Response("Invalid signature", { status: 403 });

  const providerMessageId = form.get("MessageSid");
  const providerStatus = form.get("MessageStatus");
  const errorCode = form.get("ErrorCode");
  if (
    typeof providerMessageId !== "string" ||
    typeof providerStatus !== "string"
  ) {
    return new Response("Missing message status", { status: 400 });
  }
  await ctx.runMutation(internal.notifications.updateProviderStatus, {
    providerMessageId,
    providerStatus,
    error:
      typeof errorCode === "string" && errorCode
        ? `Twilio delivery error ${errorCode}`
        : undefined,
  });
  return new Response("OK", { status: 200 });
});

export const updateProviderStatus = internalMutation({
  args: {
    providerMessageId: v.string(),
    providerStatus: v.string(),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db
      .query("notificationMessages")
      .withIndex("by_providerMessageId", (q) =>
        q.eq("providerMessageId", args.providerMessageId),
      )
      .unique();
    if (!message) return null;
    if (message.status === "delivered") return null;
    if (args.providerStatus === "delivered" || args.providerStatus === "read") {
      await ctx.db.patch("notificationMessages", message._id, {
        status: "delivered",
        retryable: false,
        lastError: undefined,
      });
    } else if (
      args.providerStatus === "undelivered" ||
      args.providerStatus === "failed"
    ) {
      const error = args.error ?? "Twilio could not deliver this message";
      const attempts = message.attempts.slice();
      const lastAttempt = attempts.at(-1);
      if (lastAttempt) {
        attempts[attempts.length - 1] = {
          ...lastAttempt,
          outcome: "failed",
          error,
        };
      }
      await ctx.db.patch("notificationMessages", message._id, {
        status: "failed",
        lastError: error,
        retryable: message.attemptCount < MAX_ATTEMPTS,
        attempts,
      });
    } else if (args.providerStatus === "sent") {
      await ctx.db.patch("notificationMessages", message._id, {
        status: "sent",
      });
    }
    return null;
  },
});
