import { v } from "convex/values";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ActionCtx } from "./_generated/server";
import { action, env, httpAction, internalAction } from "./_generated/server";
import { fail } from "./lib/errors";

type JsonRecord = Record<string, unknown>;
type PaystackVerificationResult = {
  status: "missing" | "pending" | "succeeded" | "failed" | "review";
  invoiceId?: Id<"billingInvoices">;
  resultDescription?: string;
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hexToBytes(value: string) {
  if (!/^[\da-f]{128}$/i.test(value)) return null;
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array) {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left[index] ^ right[index];
  }
  return mismatch === 0;
}

async function hmacSha512(keyValue: string, message: Uint8Array) {
  const messageBuffer = new ArrayBuffer(message.byteLength);
  new Uint8Array(messageBuffer).set(message);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(keyValue),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, messageBuffer));
}

export async function verifyPaystackWebhookSignature(input: {
  rawBody: Uint8Array;
  paystackSignature: string | null;
  legacySignature: string | null;
  webhookSecret?: string;
  secretKey?: string;
  now?: number;
}) {
  if (input.paystackSignature && input.webhookSecret) {
    let timestamp: number | undefined;
    const signatures: string[] = [];
    for (const part of input.paystackSignature.split(",")) {
      const equalsAt = part.indexOf("=");
      if (equalsAt === -1) continue;
      const key = part.slice(0, equalsAt).trim();
      const value = part.slice(equalsAt + 1).trim();
      if (key === "t") {
        if (timestamp !== undefined || !/^\d+$/.test(value)) return false;
        timestamp = Number(value);
      } else if (key === "v1") {
        const separatorAt = value.indexOf(":");
        if (
          separatorAt === -1 ||
          !value.slice(0, separatorAt).startsWith("whk_")
        ) {
          continue;
        }
        signatures.push(value.slice(separatorAt + 1));
      }
    }
    const currentTime = input.now ?? Math.floor(Date.now() / 1000);
    if (
      timestamp === undefined ||
      Math.abs(currentTime - timestamp) > 300 ||
      signatures.length === 0
    ) {
      return false;
    }
    const prefix = new TextEncoder().encode(`${timestamp}.`);
    const signedBody = new Uint8Array(prefix.length + input.rawBody.length);
    signedBody.set(prefix);
    signedBody.set(input.rawBody, prefix.length);
    const expected = await hmacSha512(input.webhookSecret, signedBody);
    return signatures.some((signature) => {
      const supplied = hexToBytes(signature);
      return supplied !== null && constantTimeEqual(expected, supplied);
    });
  }

  if (input.legacySignature && input.secretKey) {
    const supplied = hexToBytes(input.legacySignature);
    if (!supplied) return false;
    const expected = await hmacSha512(input.secretKey, input.rawBody);
    return constantTimeEqual(expected, supplied);
  }
  return false;
}

function paystackErrorMessage(body: unknown, fallback: string) {
  return isRecord(body) && typeof body.message === "string"
    ? body.message.slice(0, 300)
    : fallback;
}

function requiredReturnUrl() {
  if (!env.PAYSTACK_RETURN_URL) {
    throw new Error(
      "Configure PAYSTACK_RETURN_URL in Convex environment variables",
    );
  }
  const url = new URL(env.PAYSTACK_RETURN_URL);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("PAYSTACK_RETURN_URL must be an HTTPS application URL");
  }
  return url;
}

export const initializeCheckout = internalAction({
  args: { requestId: v.id("paystackRequests") },
  handler: async (ctx, args) => {
    const request = await ctx.runQuery(
      internal.billing.paystackInitializationDetails,
      { requestId: args.requestId },
    );
    if (!request || request.status !== "pending") return null;

    const secretKey = env.PAYSTACK_SECRET_KEY;
    if (!secretKey) {
      const message =
        "Configure PAYSTACK_SECRET_KEY in Convex environment variables";
      await ctx.runMutation(internal.billing.failPaystackInitialization, {
        requestId: args.requestId,
        message,
      });
      throw new Error(message);
    }

    let callbackUrl: URL;
    try {
      callbackUrl = requiredReturnUrl();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Invalid Paystack return URL";
      await ctx.runMutation(internal.billing.failPaystackInitialization, {
        requestId: args.requestId,
        message,
      });
      throw error;
    }
    callbackUrl.searchParams.set("reference", request.reference);

    let response: Response;
    try {
      response = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: request.email,
          amount: String(request.amountCents),
          currency: request.currency,
          reference: request.reference,
          callback_url: callbackUrl.toString(),
          metadata: {
            invoice_number: request.invoiceNumber,
            invoice_id: request.invoiceId,
          },
        }),
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not reach Paystack";
      await ctx.runMutation(internal.billing.failPaystackInitialization, {
        requestId: args.requestId,
        message,
      });
      throw error;
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      const message = "Paystack returned an unreadable checkout response";
      await ctx.runMutation(internal.billing.failPaystackInitialization, {
        requestId: args.requestId,
        message,
      });
      throw new Error(message);
    }
    if (
      !response.ok ||
      !isRecord(body) ||
      body.status !== true ||
      !isRecord(body.data) ||
      typeof body.data.authorization_url !== "string" ||
      body.data.reference !== request.reference
    ) {
      const message = paystackErrorMessage(
        body,
        "Paystack did not create a checkout session",
      );
      await ctx.runMutation(internal.billing.failPaystackInitialization, {
        requestId: args.requestId,
        message,
      });
      throw new Error(message);
    }

    const authorizationUrl = new URL(body.data.authorization_url);
    if (
      authorizationUrl.protocol !== "https:" ||
      authorizationUrl.hostname !== "checkout.paystack.com"
    ) {
      const message = "Paystack returned an invalid checkout URL";
      await ctx.runMutation(internal.billing.failPaystackInitialization, {
        requestId: args.requestId,
        message,
      });
      throw new Error(message);
    }
    await ctx.runMutation(internal.billing.setPaystackAuthorizationUrl, {
      requestId: args.requestId,
      authorizationUrl: authorizationUrl.toString(),
    });
    return null;
  },
});

async function verifyTransaction(
  ctx: ActionCtx,
  reference: string,
): Promise<PaystackVerificationResult> {
  const request = await ctx.runQuery(
    internal.billing.paystackVerificationDetails,
    { reference },
  );
  if (!request) return { status: "missing" as const };
  if (request.status !== "pending") {
    return { status: request.status, invoiceId: request.invoiceId };
  }
  const secretKey = env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    fail(
      "BAD_REQUEST",
      "Configure PAYSTACK_SECRET_KEY before verifying Paystack payments",
    );
  }

  const response = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    {
      headers: { Authorization: `Bearer ${secretKey}` },
    },
  );
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error("Paystack returned an unreadable verification response");
  }
  if (
    !response.ok ||
    !isRecord(body) ||
    body.status !== true ||
    !isRecord(body.data)
  ) {
    throw new Error(
      paystackErrorMessage(body, "Paystack could not verify the transaction"),
    );
  }

  const transaction = body.data;
  const status =
    transaction.status === "success"
      ? "success"
      : transaction.status === "failed" || transaction.status === "abandoned"
        ? "failed"
        : undefined;
  if (!status) {
    return {
      status: "pending" as const,
      invoiceId: request.invoiceId,
      resultDescription: "Paystack has not returned a final payment status",
    };
  }
  const result: PaystackVerificationResult = await ctx.runMutation(
    internal.billing.completePaystackPayment,
    {
      reference,
      returnedReference:
        typeof transaction.reference === "string"
          ? transaction.reference
          : undefined,
      status,
      amountCents:
        typeof transaction.amount === "number" ? transaction.amount : undefined,
      currency:
        typeof transaction.currency === "string"
          ? transaction.currency
          : undefined,
      transactionId:
        typeof transaction.id === "number" || typeof transaction.id === "string"
          ? String(transaction.id)
          : undefined,
      channel:
        typeof transaction.channel === "string"
          ? transaction.channel
          : undefined,
      message:
        typeof transaction.gateway_response === "string"
          ? transaction.gateway_response
          : undefined,
    },
  );
  return {
    ...result,
    resultDescription:
      result.status === "review"
        ? "Paystack confirmed payment, but it needs manual reconciliation"
        : result.status === "failed"
          ? "Paystack did not complete the payment"
          : "Payment verified",
  };
}

export const verifyCheckout = action({
  args: { reference: v.string() },
  handler: async (ctx, args): Promise<PaystackVerificationResult> => {
    const request = await ctx.runQuery(api.billing.paystackReturnRequest, {
      reference: args.reference,
    });
    if (!request) fail("NOT_FOUND", "Paystack payment request was not found");
    return await verifyTransaction(ctx, args.reference);
  },
});

export const verifyWebhookPayment = internalAction({
  args: { reference: v.string() },
  handler: async (ctx, args): Promise<PaystackVerificationResult> => {
    return await verifyTransaction(ctx, args.reference);
  },
});

export const paystackWebhook = httpAction(async (ctx, request) => {
  const rawBody = new Uint8Array(await request.arrayBuffer());
  const valid = await verifyPaystackWebhookSignature({
    rawBody,
    paystackSignature: request.headers.get("paystack-signature"),
    legacySignature: request.headers.get("x-paystack-signature"),
    webhookSecret: env.PAYSTACK_WEBHOOK_SECRET,
    secretKey: env.PAYSTACK_SECRET_KEY,
  });
  if (!valid)
    return new Response("Invalid Paystack signature", { status: 401 });

  let event: unknown;
  try {
    event = JSON.parse(new TextDecoder().decode(rawBody));
  } catch {
    return new Response("Invalid Paystack webhook body", { status: 400 });
  }
  if (
    isRecord(event) &&
    event.event === "charge.success" &&
    isRecord(event.data) &&
    typeof event.data.reference === "string" &&
    event.data.reference.length <= 100
  ) {
    await ctx.scheduler.runAfter(0, internal.paystack.verifyWebhookPayment, {
      reference: event.data.reference,
    });
  }
  return new Response("Webhook received", { status: 200 });
});
