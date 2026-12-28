import { v } from "convex/values";

export const NOTIFICATION_EVENTS = {
  carpet_quote: "Carpet quote shared",
  carpet_stage: "Carpet processing stage changed",
  pickup_delivery: "Pickup/delivery confirmation",
  wash_ready: "Car wash ready for pickup",
} as const;

export type NotificationEvent = keyof typeof NOTIFICATION_EVENTS;

export const NOTIFICATION_CHANNELS = ["sms", "whatsapp", "email"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const notificationEventValidator = v.union(
  v.literal("carpet_quote"),
  v.literal("carpet_stage"),
  v.literal("pickup_delivery"),
  v.literal("wash_ready"),
  v.literal("manual"),
);
export const notificationTemplateEventValidator = v.union(
  v.literal("carpet_quote"),
  v.literal("carpet_stage"),
  v.literal("pickup_delivery"),
  v.literal("wash_ready"),
);
export const notificationChannelValidator = v.union(
  v.literal("phone"),
  v.literal("sms"),
  v.literal("whatsapp"),
  v.literal("email"),
);
export const notificationTemplateChannelValidator = v.union(
  v.literal("sms"),
  v.literal("whatsapp"),
  v.literal("email"),
);
export const notificationStatusValidator = v.union(
  v.literal("queued"),
  v.literal("sending"),
  v.literal("sent"),
  v.literal("delivered"),
  v.literal("failed"),
  v.literal("skipped"),
);

export type NotificationTemplate = {
  eventKey: NotificationEvent;
  channel: NotificationChannel;
  subject?: string;
  body: string;
  twilioContentSid?: string;
  enabled: boolean;
};

const templates: Record<
  NotificationEvent,
  Record<
    NotificationChannel,
    Omit<NotificationTemplate, "eventKey" | "channel">
  >
> = {
  carpet_quote: {
    sms: {
      body: "Hi {{customerName}}, quote {{orderNumber}} is ready for approval: {{approvalUrl}}",
      enabled: true,
    },
    whatsapp: {
      body: "Hi {{customerName}}, quote {{orderNumber}} is ready for approval: {{approvalUrl}}",
      enabled: true,
    },
    email: {
      subject: "Your carpet cleaning quote {{orderNumber}}",
      body: "Hi {{customerName}}, your carpet cleaning quote {{orderNumber}} is ready. Review and approve it here: {{approvalUrl}}",
      enabled: true,
    },
  },
  carpet_stage: {
    sms: {
      body: "Hi {{customerName}}, carpet order {{orderNumber}} moved to {{stageName}}.",
      enabled: true,
    },
    whatsapp: {
      body: "Hi {{customerName}}, carpet order {{orderNumber}} moved to {{stageName}}.",
      enabled: true,
    },
    email: {
      subject: "Update on carpet order {{orderNumber}}",
      body: "Hi {{customerName}}, your carpet order {{orderNumber}} moved to {{stageName}}.",
      enabled: true,
    },
  },
  pickup_delivery: {
    sms: {
      body: "Hi {{customerName}}, the {{stopKind}} for order {{orderNumber}} is complete. Confirm here: {{confirmationUrl}}",
      enabled: true,
    },
    whatsapp: {
      body: "Hi {{customerName}}, the {{stopKind}} for order {{orderNumber}} is complete. Confirm here: {{confirmationUrl}}",
      enabled: true,
    },
    email: {
      subject: "{{stopKind}} completed for carpet order {{orderNumber}}",
      body: "Hi {{customerName}}, the {{stopKind}} for your carpet order {{orderNumber}} is complete. Confirm the handoff here: {{confirmationUrl}}",
      enabled: true,
    },
  },
  wash_ready: {
    sms: {
      body: "Hi {{customerName}}, vehicle {{jobNumber}} is ready for pickup at {{branchName}}.",
      enabled: true,
    },
    whatsapp: {
      body: "Hi {{customerName}}, vehicle {{jobNumber}} is ready for pickup at {{branchName}}.",
      enabled: true,
    },
    email: {
      subject: "Your vehicle is ready for pickup",
      body: "Hi {{customerName}}, vehicle {{jobNumber}} is ready for pickup at {{branchName}}. Contact us at {{branchPhone}} if you need help.",
      enabled: true,
    },
  },
};

export function defaultNotificationTemplate(
  eventKey: NotificationEvent,
  channel: NotificationChannel,
): NotificationTemplate {
  return { eventKey, channel, ...templates[eventKey][channel] };
}

export const DEFAULT_NOTIFICATION_TEMPLATES = Object.entries(templates).flatMap(
  ([eventKey, byChannel]) =>
    Object.entries(byChannel).map(([channel, template]) => ({
      eventKey: eventKey as NotificationEvent,
      channel: channel as NotificationChannel,
      ...template,
    })),
);
