import { defineApp } from "convex/server";
import { v } from "convex/values";

const app = defineApp({
  env: {
    HERCULES_OIDC_AUTHORITY: v.string(),
    HERCULES_OIDC_CLIENT_ID: v.string(),
    MPESA_ENVIRONMENT: v.optional(
      v.union(v.literal("sandbox"), v.literal("production")),
    ),
    MPESA_CONSUMER_KEY: v.optional(v.string()),
    MPESA_CONSUMER_SECRET: v.optional(v.string()),
    MPESA_SHORTCODE: v.optional(v.string()),
    MPESA_PASSKEY: v.optional(v.string()),
    MPESA_CALLBACK_URL: v.optional(v.string()),
    MPESA_CALLBACK_SECRET: v.optional(v.string()),
    PAYSTACK_SECRET_KEY: v.optional(v.string()),
    PAYSTACK_WEBHOOK_SECRET: v.optional(v.string()),
    PAYSTACK_RETURN_URL: v.optional(v.string()),
    NOTIFICATIONS_APP_URL: v.optional(v.string()),
    TWILIO_ACCOUNT_SID: v.optional(v.string()),
    TWILIO_AUTH_TOKEN: v.optional(v.string()),
    TWILIO_SMS_FROM: v.optional(v.string()),
    TWILIO_WHATSAPP_FROM: v.optional(v.string()),
    TWILIO_STATUS_CALLBACK_URL: v.optional(v.string()),
    RESEND_API_KEY: v.optional(v.string()),
    RESEND_FROM_EMAIL: v.optional(v.string()),
  },
});

export default app;
