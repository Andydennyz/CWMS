import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { branchScope, requirePermission } from "../lib/access";
import { logAudit } from "../lib/audit";
import { fail, optionalText } from "../lib/errors";
import { publicAppLink, queueCustomerNotification } from "../lib/notifications";
import { hashQuoteToken, newQuoteToken } from "../shared/carpetQuote";

const TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const LINK_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export const issueLink = mutation({
  args: { orderId: v.id("carpetOrders") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.quotes");
    const order = await ctx.db.get("carpetOrders", args.orderId);
    if (!order) fail("NOT_FOUND", "Carpet order not found");
    branchScope(staff, order.branchId);
    if (order.quoteStatus === "approved") {
      fail("CONFLICT", "This quote is already approved");
    }

    const token = newQuoteToken();
    const now = Date.now();
    const expiresAt = now + LINK_LIFETIME_MS;
    await ctx.db.patch("carpetOrders", order._id, {
      quoteStatus: "pending",
      quoteTokenHash: await hashQuoteToken(token),
      quoteExpiresAt: expiresAt,
      quoteRespondedAt: undefined,
      quoteResponseNote: undefined,
    });
    const approvalLink = publicAppLink(`/carpet-quote/${token}`);
    await queueCustomerNotification(ctx, {
      branchId: order.branchId,
      customerId: order.customerId,
      eventKey: "carpet_quote",
      sourceId: order._id,
      idempotencyKey: `carpet_quote:${order._id}:${expiresAt}`,
      variables: {
        customerName: order.customerName,
        orderNumber: order.number,
        approvalUrl: approvalLink.href,
      },
      linkError: approvalLink.error,
    });
    await logAudit(ctx, staff, {
      action: "carpetQuote.linkIssued",
      entityType: "carpetOrder",
      entityId: order._id,
      summary: `Issued a customer quote approval link for ${order.number}`,
      branchId: order.branchId,
    });
    return { token, expiresAt };
  },
});

export const getPublic = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    if (!TOKEN_PATTERN.test(args.token)) return null;
    const tokenHash = await hashQuoteToken(args.token);
    const order = await ctx.db
      .query("carpetOrders")
      .withIndex("by_quoteTokenHash", (q) => q.eq("quoteTokenHash", tokenHash))
      .unique();
    if (!order || order.quoteTokenHash !== tokenHash) return null;
    if (
      order.quoteStatus === "pending" &&
      (!order.quoteExpiresAt || order.quoteExpiresAt <= Date.now())
    ) {
      return null;
    }
    const [carpets, business] = await Promise.all([
      ctx.db
        .query("carpets")
        .withIndex("by_orderId", (q) => q.eq("orderId", order._id))
        .take(30),
      order.workspaceId
        ? ctx.db
            .query("businessSettings")
            .withIndex("by_workspaceId", (q) =>
              q.eq("workspaceId", order.workspaceId),
            )
            .first()
        : ctx.db.query("businessSettings").first(),
    ]);
    return {
      number: order.number,
      customerName: order.customerName,
      quoteStatus: order.quoteStatus ?? "not_shared",
      quoteExpiresAt: order.quoteExpiresAt,
      quoteRespondedAt: order.quoteRespondedAt,
      quoteResponseNote: order.quoteResponseNote,
      itemsSubtotalCents: order.itemsSubtotalCents,
      minimumOrderAdjustmentCents: order.minimumOrderAdjustmentCents,
      transportFeeCents: order.transportFeeCents,
      discountCents: order.discountCents,
      discountReason: order.discountReason,
      totalCents: order.totalCents,
      currency: business?.currency ?? "KES",
      carpets: carpets.map((carpet) => ({
        trackingNumber: carpet.trackingNumber,
        description: carpet.description,
        category: carpet.category,
        cleaningMethod: carpet.cleaningMethod,
        totalCents: carpet.totalCents,
      })),
    };
  },
});

export const respondPublic = mutation({
  args: {
    token: v.string(),
    decision: v.union(v.literal("approved"), v.literal("declined")),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (!TOKEN_PATTERN.test(args.token)) {
      fail("NOT_FOUND", "This quote link is invalid or expired");
    }
    const tokenHash = await hashQuoteToken(args.token);
    const order = await ctx.db
      .query("carpetOrders")
      .withIndex("by_quoteTokenHash", (q) => q.eq("quoteTokenHash", tokenHash))
      .unique();
    if (!order || order.quoteStatus !== "pending") {
      fail("NOT_FOUND", "This quote link is invalid or has already been used");
    }
    if (!order.quoteExpiresAt || order.quoteExpiresAt <= Date.now()) {
      fail("NOT_FOUND", "This quote link has expired");
    }
    const note = optionalText(args.note, "Response note", 500);
    const quoteRespondedAt = new Date().toISOString();
    await ctx.db.patch("carpetOrders", order._id, {
      quoteStatus: args.decision,
      quoteRespondedAt,
      quoteResponseNote: note,
    });
    return { decision: args.decision, quoteRespondedAt };
  },
});
