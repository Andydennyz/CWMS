import { v } from "convex/values";
import { action, env, httpAction, internalAction } from "./_generated/server";
import { api, internal } from "./_generated/api";
import { fail } from "./lib/errors";
import { normalizePhone } from "./shared/phone";
import { SUBSCRIPTION_PRICE_CENTS } from "./subscriptions";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredConfig() {
  const {
    MPESA_ENVIRONMENT: environment,
    MPESA_CONSUMER_KEY: consumerKey,
    MPESA_CONSUMER_SECRET: consumerSecret,
    MPESA_SHORTCODE: shortcode,
    MPESA_PASSKEY: passkey,
    MPESA_CALLBACK_URL: callbackUrl,
    MPESA_CALLBACK_SECRET: callbackSecret,
  } = env;
  if (
    !environment ||
    !consumerKey ||
    !consumerSecret ||
    !shortcode ||
    !passkey ||
    !callbackUrl ||
    !callbackSecret
  ) {
    fail(
      "BAD_REQUEST",
      "Configure all MPESA_* Convex environment variables before requesting STK Push",
    );
  }
  if (callbackSecret.length < 32) {
    fail("BAD_REQUEST", "MPESA_CALLBACK_SECRET must be at least 32 characters");
  }
  const callback = new URL(callbackUrl);
  if (
    callback.protocol !== "https:" ||
    callback.pathname !== "/mpesa/stk-callback" ||
    callback.search ||
    callback.hash
  ) {
    fail(
      "BAD_REQUEST",
      "MPESA_CALLBACK_URL must be the HTTPS Convex /mpesa/stk-callback endpoint",
    );
  }
  const baseUrl =
    environment === "sandbox"
      ? "https://sandbox.safaricom.co.ke"
      : "https://api.safaricom.co.ke";
  return {
    baseUrl,
    consumerKey,
    consumerSecret,
    shortcode,
    passkey,
    callbackUrl,
    callbackSecret,
  };
}

async function accessToken(config: ReturnType<typeof requiredConfig>) {
  const response = await fetch(
    `${config.baseUrl}/oauth/v1/generate?grant_type=client_credentials`,
    {
      headers: {
        Authorization: `Basic ${btoa(`${config.consumerKey}:${config.consumerSecret}`)}`,
      },
    },
  );
  const body: unknown = await response.json();
  if (
    !response.ok ||
    !isRecord(body) ||
    typeof body.access_token !== "string"
  ) {
    throw new Error(
      "Safaricom authentication failed; check the Daraja credentials and environment",
    );
  }
  return body.access_token;
}

function timestampNairobi(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  return `${values.year}${values.month}${values.day}${values.hour}${values.minute}${values.second}`;
}

async function stkQuery(
  config: ReturnType<typeof requiredConfig>,
  checkoutRequestId: string,
) {
  const timestamp = timestampNairobi();
  const password = btoa(`${config.shortcode}${config.passkey}${timestamp}`);
  const response = await fetch(
    `${config.baseUrl}/mpesa/stkpushquery/v1/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await accessToken(config)}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        BusinessShortCode: config.shortcode,
        Password: password,
        Timestamp: timestamp,
        CheckoutRequestID: checkoutRequestId,
      }),
    },
  );
  const body: unknown = await response.json();
  if (!response.ok || !isRecord(body)) {
    throw new Error("Safaricom could not verify the STK transaction status");
  }
  return body;
}

export const createStkPush = action({
  args: {
    invoiceId: v.id("billingInvoices"),
    amountCents: v.number(),
    phone: v.string(),
  },
  handler: async (ctx, args) => {
    const config = requiredConfig();
    const invoice = await ctx.runQuery(api.billing.getInvoice, {
      invoiceId: args.invoiceId,
    });
    if (!invoice || invoice.status === "cancelled") {
      fail("NOT_FOUND", "An active invoice is required");
    }
    if (invoice.status === "draft") {
      fail("BAD_REQUEST", "Issue this draft before requesting payment");
    }
    if (
      !Number.isSafeInteger(args.amountCents) ||
      args.amountCents <= 0 ||
      args.amountCents > invoice.balanceCents ||
      args.amountCents % 100 !== 0
    ) {
      fail(
        "BAD_REQUEST",
        "STK amount must be a whole-shilling amount within the balance due",
      );
    }
    const shift = await ctx.runQuery(api.billing.openShiftForAction, {
      branchId: invoice.branchId,
    });
    if (!shift)
      fail(
        "BAD_REQUEST",
        "Open a cashier shift before requesting M-Pesa payment",
      );
    const settings = await ctx.runQuery(api.billing.settings, {});
    if (!settings.enabledPaymentMethods.includes("mpesa")) {
      fail("BAD_REQUEST", "M-Pesa is disabled in billing settings");
    }
    const latestRequest = await ctx.runQuery(api.billing.latestStkRequest, {
      invoiceId: args.invoiceId,
    });
    if (latestRequest?.status === "pending") {
      fail(
        "CONFLICT",
        "An M-Pesa prompt is already awaiting a result for this invoice",
      );
    }
    const phone = normalizePhone(args.phone);
    if (!/^254[17]\d{8}$/.test(phone)) {
      fail(
        "BAD_REQUEST",
        "Enter a valid Kenyan mobile number, such as 0712345678",
      );
    }
    const timestamp = timestampNairobi();
    const callback = new URL(config.callbackUrl);
    callback.searchParams.set("token", config.callbackSecret);
    const token = await accessToken(config);
    const response = await fetch(
      `${config.baseUrl}/mpesa/stkpush/v1/processrequest`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          BusinessShortCode: config.shortcode,
          Password: btoa(`${config.shortcode}${config.passkey}${timestamp}`),
          Timestamp: timestamp,
          TransactionType: "CustomerPayBillOnline",
          Amount: args.amountCents / 100,
          PartyA: phone,
          PartyB: config.shortcode,
          PhoneNumber: phone,
          CallBackURL: callback.toString(),
          AccountReference: invoice.number,
          TransactionDesc: `Payment for ${invoice.number}`.slice(0, 20),
        }),
      },
    );
    const body: unknown = await response.json();
    if (
      !response.ok ||
      !isRecord(body) ||
      body.ResponseCode !== "0" ||
      typeof body.MerchantRequestID !== "string" ||
      typeof body.CheckoutRequestID !== "string"
    ) {
      const description =
        isRecord(body) && typeof body.errorMessage === "string"
          ? body.errorMessage
          : "Safaricom did not accept the STK request";
      throw new Error(description);
    }
    await ctx.runMutation(internal.billing.recordStkRequest, {
      invoiceId: args.invoiceId,
      shiftId: shift._id,
      phone,
      amountCents: args.amountCents,
      merchantRequestId: body.MerchantRequestID,
      checkoutRequestId: body.CheckoutRequestID,
      employeeId: shift.cashierEmployeeId,
    });
    return {
      checkoutRequestId: body.CheckoutRequestID,
      message:
        typeof body.CustomerMessage === "string"
          ? body.CustomerMessage
          : "STK prompt sent to the customer's phone",
    };
  },
});

export const createWorkspaceSubscriptionStkPush = action({
  args: { phone: v.string() },
  handler: async (ctx, args) => {
    const config = requiredConfig();
    const renewal = await ctx.runQuery(api.subscriptions.renewalContext, {});
    if (renewal.pendingPayment) {
      fail(
        "CONFLICT",
        "An M-Pesa renewal request is already awaiting a result",
      );
    }
    const phone = normalizePhone(args.phone);
    if (!/^254[17]\d{8}$/.test(phone)) {
      fail(
        "BAD_REQUEST",
        "Enter a valid Kenyan mobile number, such as 0712345678",
      );
    }

    const timestamp = timestampNairobi();
    const callback = new URL(config.callbackUrl);
    callback.searchParams.set("token", config.callbackSecret);
    const response = await fetch(
      `${config.baseUrl}/mpesa/stkpush/v1/processrequest`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${await accessToken(config)}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          BusinessShortCode: config.shortcode,
          Password: btoa(`${config.shortcode}${config.passkey}${timestamp}`),
          Timestamp: timestamp,
          TransactionType: "CustomerPayBillOnline",
          Amount: SUBSCRIPTION_PRICE_CENTS / 100,
          PartyA: phone,
          PartyB: config.shortcode,
          PhoneNumber: phone,
          CallBackURL: callback.toString(),
          AccountReference: `SUB-${renewal.workspaceId.slice(0, 8)}`,
          TransactionDesc: "Workspace renewal",
        }),
      },
    );
    const body: unknown = await response.json();
    if (
      !response.ok ||
      !isRecord(body) ||
      body.ResponseCode !== "0" ||
      typeof body.CheckoutRequestID !== "string"
    ) {
      const description =
        isRecord(body) && typeof body.errorMessage === "string"
          ? body.errorMessage
          : "Safaricom did not accept the workspace renewal request";
      throw new Error(description);
    }

    await ctx.runMutation(internal.subscriptions.recordMpesaRequest, {
      workspaceId: renewal.workspaceId,
      phone,
      checkoutRequestId: body.CheckoutRequestID,
      initiatedByEmail: renewal.email,
    });
    return {
      checkoutRequestId: body.CheckoutRequestID,
      message:
        typeof body.CustomerMessage === "string"
          ? body.CustomerMessage
          : "M-Pesa prompt sent. Your workspace will reactivate after payment confirmation.",
    };
  },
});

export const verifyStkCallback = internalAction({
  args: {
    checkoutRequestId: v.string(),
    amountCents: v.number(),
    phone: v.string(),
    receipt: v.string(),
  },
  handler: async (ctx, args) => {
    const request = await ctx.runQuery(internal.billing.pendingStkRequest, {
      checkoutRequestId: args.checkoutRequestId,
    });
    const subscriptionRequest = request
      ? null
      : await ctx.runQuery(internal.subscriptions.pendingStkRequest, {
          checkoutRequestId: args.checkoutRequestId,
        });
    const pending = request ?? subscriptionRequest;
    if (!pending || pending.status !== "pending") {
      return {
        accepted: false,
        description: "STK request not found or already handled",
      };
    }
    if (
      pending.amountCents !== args.amountCents ||
      pending.phone !== normalizePhone(args.phone) ||
      !/^[A-Z0-9]{10}$/.test(args.receipt)
    ) {
      return {
        accepted: false,
        description: "Callback details do not match the STK request",
      };
    }
    const status = await stkQuery(requiredConfig(), args.checkoutRequestId);
    const resultCode =
      typeof status.ResultCode === "number"
        ? status.ResultCode
        : typeof status.ResultCode === "string"
          ? Number(status.ResultCode)
          : undefined;
    if (resultCode === undefined || !Number.isFinite(resultCode)) {
      return {
        accepted: false,
        description: "Safaricom has not returned a final STK status",
      };
    }
    if (resultCode !== 0) {
      const description =
        typeof status.ResultDesc === "string"
          ? status.ResultDesc
          : "Safaricom did not confirm the transaction";
      if (request) {
        await ctx.runMutation(internal.billing.completeStkRequest, {
          checkoutRequestId: args.checkoutRequestId,
          resultCode,
          resultDescription: description,
        });
      } else {
        await ctx.runMutation(internal.subscriptions.completeStkRequest, {
          checkoutRequestId: args.checkoutRequestId,
          resultCode,
          resultDescription: description,
        });
      }
      return { accepted: false, description };
    }
    if (request) {
      await ctx.runMutation(internal.billing.completeStkRequest, {
        checkoutRequestId: args.checkoutRequestId,
        resultCode: 0,
        resultDescription: "Payment verified through Daraja STK query",
        receipt: args.receipt,
      });
    } else {
      await ctx.runMutation(internal.subscriptions.completeStkRequest, {
        checkoutRequestId: args.checkoutRequestId,
        resultCode: 0,
        resultDescription: "Payment verified through Daraja STK query",
        receipt: args.receipt,
      });
    }
    return { accepted: true, description: "Payment verified" };
  },
});

export const darajaCallback = httpAction(async (ctx, request) => {
  const config = requiredConfig();
  const url = new URL(request.url);
  if (url.searchParams.get("token") !== config.callbackSecret) {
    return new Response("Unauthorized", { status: 401 });
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return new Response("Invalid callback payload", { status: 400 });
  }
  if (
    !isRecord(payload) ||
    !isRecord(payload.Body) ||
    !isRecord(payload.Body.stkCallback)
  ) {
    return new Response("Invalid STK callback", { status: 400 });
  }
  const callback = payload.Body.stkCallback;
  const checkoutRequestId = callback.CheckoutRequestID;
  const resultCode =
    typeof callback.ResultCode === "number"
      ? callback.ResultCode
      : typeof callback.ResultCode === "string"
        ? Number(callback.ResultCode)
        : undefined;
  const resultDescription =
    typeof callback.ResultDesc === "string"
      ? callback.ResultDesc
      : "STK transaction completed";
  if (typeof checkoutRequestId !== "string" || resultCode === undefined) {
    return new Response("Missing STK callback identifiers", { status: 400 });
  }
  if (resultCode !== 0) {
    const billingRequest = await ctx.runQuery(
      internal.billing.pendingStkRequest,
      { checkoutRequestId },
    );
    if (billingRequest) {
      await ctx.runMutation(internal.billing.completeStkRequest, {
        checkoutRequestId,
        resultCode,
        resultDescription,
      });
    } else {
      await ctx.runMutation(internal.subscriptions.completeStkRequest, {
        checkoutRequestId,
        resultCode,
        resultDescription,
      });
    }
    return new Response("Callback received", { status: 200 });
  }
  if (
    !isRecord(callback.CallbackMetadata) ||
    !Array.isArray(callback.CallbackMetadata.Item)
  ) {
    return new Response("Missing successful payment metadata", { status: 400 });
  }
  const values = new Map<string, unknown>();
  for (const entry of callback.CallbackMetadata.Item) {
    if (isRecord(entry) && typeof entry.Name === "string") {
      values.set(entry.Name, entry.Value);
    }
  }
  const amount = values.get("Amount");
  const receipt = values.get("MpesaReceiptNumber");
  const phone = values.get("PhoneNumber");
  if (
    typeof amount !== "number" ||
    typeof receipt !== "string" ||
    typeof phone !== "number"
  ) {
    return new Response("Invalid payment metadata", { status: 400 });
  }
  const result = await ctx.runAction(internal.mpesa.verifyStkCallback, {
    checkoutRequestId,
    amountCents: Math.round(amount * 100),
    phone: String(phone),
    receipt: receipt.toUpperCase(),
  });
  return new Response(
    result.accepted ? "Payment verified" : result.description,
    {
      status: result.accepted ? 200 : 202,
    },
  );
});
