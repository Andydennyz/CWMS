import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { logJob, moneyText, requireJob, saveJob } from "./lib/carWash";
import { nextNumber, recordDay } from "./lib/counters";
import { fail, optionalText, requireText } from "./lib/errors";
import { paymentMethod } from "./schema/payments";
import { PAYMENT_METHODS } from "./shared/carWash";
import { businessDay } from "./shared/time";

/**
 * Records money a cashier has received. M-Pesa codes are typed in by staff and
 * are not checked against Safaricom; the code can still only be used once.
 */
export const record = mutation({
  args: {
    jobId: v.id("washJobs"),
    amountCents: v.number(),
    method: paymentMethod,
    reference: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "payments.record");
    const job = await requireJob(ctx, staff, args.jobId);
    if (job.status === "cancelled") fail("BAD_REQUEST", "This job was cancelled");
    const balance = job.totalCents - job.paidCents;
    if (!Number.isInteger(args.amountCents) || args.amountCents <= 0) {
      fail("BAD_REQUEST", "Enter an amount above zero");
    }
    if (args.amountCents > balance) {
      fail("BAD_REQUEST", "The amount is more than the balance due");
    }

    let reference = optionalText(args.reference, "Reference", 40);
    if (args.method !== "cash" && !reference) {
      fail("BAD_REQUEST", "Enter the transaction reference");
    }
    let referenceKey: string | undefined;
    if (args.method !== "cash" && reference) {
      reference = reference.toUpperCase().replace(/\s/g, "");
      if (args.method === "mpesa" && !/^[A-Z0-9]{10}$/.test(reference)) {
        fail("BAD_REQUEST", "An M-Pesa code has 10 letters and numbers");
      }
      referenceKey = `${args.method}:${reference}`;
      const used = await ctx.db
        .query("payments")
        .withIndex("by_referenceKey", (q) => q.eq("referenceKey", referenceKey))
        .take(20);
      if (used.some((p) => p.status === "posted")) {
        fail("CONFLICT", "This reference is already recorded on another payment");
      }
    }

    const number = await nextNumber(ctx, "RCT", staff.employee.workspaceId);
    const receivedAt = new Date().toISOString();
    const day = businessDay(new Date(receivedAt));
    await ctx.db.insert("payments", {
      number,
      branchId: job.branchId,
      customerId: job.customerId,
      washJobId: job._id,
      amountCents: args.amountCents,
      method: args.method,
      reference,
      referenceKey,
      receivedByName: staff.employee.fullName,
      receivedAt,
      day,
      status: "posted",
    });
    await saveJob(ctx, job, { paidCents: job.paidCents + args.amountCents });
    await recordDay(ctx, "washRevenueCents", job.branchId, day, args.amountCents);
    await logJob(ctx, staff, job, "payment",
      `${number} ${await moneyText(ctx, args.amountCents, staff.employee.workspaceId)} by ${PAYMENT_METHODS[args.method]}`);
    return number;
  },
});

export const reverse = mutation({
  args: { paymentId: v.id("payments"), reason: v.string() },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "payments.reverse");
    const payment = await ctx.db.get("payments", args.paymentId);
    if (!payment) fail("NOT_FOUND", "Payment not found");
    const job = await requireJob(ctx, staff, payment.washJobId);
    if (payment.status === "reversed") fail("CONFLICT", "This payment is already reversed");
    const reason = requireText(args.reason, "Reason", 300);

    await ctx.db.patch("payments", payment._id, {
      status: "reversed",
      reversedReason: reason,
      reversedByName: staff.employee.fullName,
      reversedAt: new Date().toISOString(),
    });
    await saveJob(ctx, job, { paidCents: job.paidCents - payment.amountCents });
    await recordDay(ctx, "washRevenueCents", job.branchId, payment.day, -payment.amountCents);
    await logJob(ctx, staff, job, "payment_reversed",
      `Reversed ${payment.number} (${await moneyText(ctx, payment.amountCents, staff.employee.workspaceId)}): ${reason}`);
    return null;
  },
});
