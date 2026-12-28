import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";
import { env } from "../_generated/server";
import { defaultNotificationTemplate } from "../shared/notifications";
import type {
  NotificationChannel,
  NotificationEvent,
} from "../shared/notifications";

type QueueNotificationArgs = {
  branchId: Id<"branches">;
  customerId: Id<"customers">;
  eventKey: NotificationEvent;
  sourceId: string;
  idempotencyKey: string;
  variables: Record<string, string>;
  linkError?: string;
};

export function publicAppLink(path: string) {
  const baseUrl = env.NOTIFICATIONS_APP_URL;
  if (!baseUrl) {
    return {
      href: "",
      error: "Configure NOTIFICATIONS_APP_URL in Convex before sending links",
    };
  }
  try {
    const base = new URL(baseUrl);
    if (
      base.protocol !== "https:" &&
      !(base.protocol === "http:" && base.hostname === "localhost")
    ) {
      return {
        href: "",
        error: "NOTIFICATIONS_APP_URL must use HTTPS",
      };
    }
    return { href: new URL(path, base).href, error: undefined };
  } catch {
    return {
      href: "",
      error: "NOTIFICATIONS_APP_URL is not a valid URL",
    };
  }
}

function render(template: string, variables: Record<string, string>) {
  let unresolved = false;
  const result = template.replace(
    /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g,
    (match, key: string) => {
      const value = variables[key];
      if (value === undefined) {
        unresolved = true;
        return match;
      }
      return value;
    },
  );
  return { result, unresolved };
}

function recipientAddress(
  channel: NotificationChannel | "phone",
  phone: string,
  email: string | undefined,
) {
  if (channel === "email") return email ?? "";
  if (channel === "phone") return phone;
  return phone ? `+${phone}` : "";
}

export async function queueCustomerNotification(
  ctx: MutationCtx,
  args: QueueNotificationArgs,
): Promise<Id<"notificationMessages">> {
  const existing = await ctx.db
    .query("notificationMessages")
    .withIndex("by_idempotencyKey", (q) =>
      q.eq("idempotencyKey", args.idempotencyKey),
    )
    .unique();
  if (existing) return existing._id;

  const [customer, branch, savedTemplate] = await Promise.all([
    ctx.db.get("customers", args.customerId),
    ctx.db.get("branches", args.branchId),
    ctx.db
      .query("notificationTemplates")
      .withIndex("by_branchId_and_eventKey_and_channel", (q) =>
        q
          .eq("branchId", args.branchId)
          .eq("eventKey", args.eventKey)
          .eq("channel", "sms"),
      )
      .first(),
  ]);
  if (!customer || customer.branchId !== args.branchId || !branch) {
    throw new Error(
      "Cannot queue a notification for a missing branch customer",
    );
  }

  const preferredChannel = customer.preferredChannel;
  const channel: NotificationChannel | "phone" =
    customer.messageConsentChannel ??
    (preferredChannel === "phone" ? "phone" : preferredChannel);
  const templateChannel: NotificationChannel =
    channel === "phone" ? "sms" : channel;
  const template =
    templateChannel === "sms"
      ? (savedTemplate ?? defaultNotificationTemplate(args.eventKey, "sms"))
      : await ctx.db
          .query("notificationTemplates")
          .withIndex("by_branchId_and_eventKey_and_channel", (q) =>
            q
              .eq("branchId", args.branchId)
              .eq("eventKey", args.eventKey)
              .eq("channel", templateChannel),
          )
          .first()
          .then(
            (saved) =>
              saved ??
              defaultNotificationTemplate(args.eventKey, templateChannel),
          );
  const renderedBody = render(template.body, args.variables);
  const renderedSubject = template.subject
    ? render(template.subject, args.variables)
    : undefined;
  const address = recipientAddress(
    channel,
    customer.phoneNormalized,
    customer.email,
  );
  let status: "queued" | "failed" | "skipped" = "queued";
  let lastError: string | undefined;
  let retryable = false;

  if (customer.status !== "active") {
    status = "skipped";
    lastError = "Customer is not active";
  } else if (
    !customer.messageConsentAt ||
    !customer.messageConsentChannel ||
    customer.messageConsentChannel !== preferredChannel
  ) {
    status = "skipped";
    lastError =
      "Customer has no recorded opt-in for the preferred messaging channel";
  } else if (!template.enabled) {
    status = "skipped";
    lastError = "This notification template is disabled";
  } else if (!address) {
    status = "skipped";
    lastError = `Customer has no ${channel} contact address`;
  } else if (args.linkError) {
    status = "failed";
    lastError = args.linkError;
    retryable = true;
  } else if (renderedBody.unresolved || renderedSubject?.unresolved) {
    status = "failed";
    lastError = "Template contains an unsupported placeholder";
  }

  const messageId = await ctx.db.insert("notificationMessages", {
    branchId: args.branchId,
    customerId: customer._id,
    recipientName: customer.fullName,
    recipientAddress: address,
    channel,
    eventKey: args.eventKey,
    subject: renderedSubject?.result,
    body: renderedBody.result,
    twilioContentSid: template.twilioContentSid,
    providerVariables:
      channel === "whatsapp"
        ? Object.fromEntries(
            Object.values(args.variables).map((value, index) => [
              String(index + 1),
              value,
            ]),
          )
        : undefined,
    status,
    attemptCount: 0,
    attempts: [],
    retryable,
    lastError,
    idempotencyKey: args.idempotencyKey,
    sourceId: args.sourceId,
    createdAt: new Date().toISOString(),
    createdByName: "Automatic notification",
  });

  if (status === "queued") {
    await ctx.scheduler.runAfter(0, internal.notifications.deliver, {
      messageId,
    });
  }
  return messageId;
}
