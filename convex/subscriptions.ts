import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import {
  internalMutation,
  internalQuery,
  query,
  type MutationCtx,
} from "./_generated/server";
import { fail, requireText } from "./lib/errors";
import { requireUser } from "./lib/access";

export const TRIAL_DURATION_MS = 14 * 24 * 60 * 60 * 1000;
export const BILLING_PERIOD_MS = 30 * 24 * 60 * 60 * 1000;
export const SUBSCRIPTION_PRICE_CENTS = 40_000;

function expiryFor(workspace: Doc<"workspaces">) {
  return workspace.paidUntilAt ?? workspace.trialEndsAt;
}

export async function scheduleWorkspaceExpiry(
  ctx: MutationCtx,
  workspaceId: Id<"workspaces">,
  expiresAt: number,
) {
  const delay = expiresAt - Date.now();
  if (delay > 0) {
    await ctx.scheduler.runAt(
      expiresAt,
      internal.subscriptions.expireWorkspace,
      { workspaceId, expectedExpiryAt: expiresAt },
    );
  } else {
    await ctx.scheduler.runAfter(0, internal.subscriptions.expireWorkspace, {
      workspaceId,
      expectedExpiryAt: expiresAt,
    });
  }
}

export async function applyPaidPeriod(
  ctx: MutationCtx,
  workspace: Doc<"workspaces">,
  now = Date.now(),
) {
  const currentExpiry = expiryFor(workspace);
  const paidUntilAt = Math.max(now, currentExpiry ?? now) + BILLING_PERIOD_MS;
  const billingSuspension =
    workspace.suspensionReason === "trial_expired" ||
    workspace.suspensionReason === "subscription_expired";
  const shouldReactivate = workspace.status === "active" || billingSuspension;

  await ctx.db.patch("workspaces", workspace._id, {
    paidUntilAt,
    subscriptionStatus: "active",
    status: shouldReactivate ? "active" : "suspended",
    suspensionReason: shouldReactivate
      ? undefined
      : (workspace.suspensionReason ?? "manual"),
    updatedAt: new Date(now).toISOString(),
  });
  await scheduleWorkspaceExpiry(ctx, workspace._id, paidUntilAt);
  return paidUntilAt;
}

export async function applyManualExtension(
  ctx: MutationCtx,
  workspace: Doc<"workspaces">,
  days: number,
  now = Date.now(),
) {
  if (!Number.isInteger(days) || days < 1 || days > 365) {
    fail("BAD_REQUEST", "Extension must be between 1 and 365 days");
  }
  const currentExpiry = expiryFor(workspace);
  const paidUntilAt =
    Math.max(now, currentExpiry ?? now) + days * 24 * 60 * 60 * 1000;
  const billingSuspension =
    workspace.suspensionReason === "trial_expired" ||
    workspace.suspensionReason === "subscription_expired";
  const shouldReactivate = workspace.status === "active" || billingSuspension;

  await ctx.db.patch("workspaces", workspace._id, {
    paidUntilAt,
    subscriptionStatus: "active",
    status: shouldReactivate ? "active" : "suspended",
    suspensionReason: shouldReactivate
      ? undefined
      : (workspace.suspensionReason ?? "manual"),
    updatedAt: new Date(now).toISOString(),
  });
  await scheduleWorkspaceExpiry(ctx, workspace._id, paidUntilAt);
  return paidUntilAt;
}

export const migrateWorkspaceTrials = internalMutation({
  args: {},
  handler: async (ctx) => {
    const batchSize = 500;
    const workspaces = await ctx.db
      .query("workspaces")
      .withIndex("by_subscriptionStatus", (q) =>
        q.eq("subscriptionStatus", undefined),
      )
      .take(batchSize);
    const now = Date.now();

    for (const workspace of workspaces) {
      const trialStartedAt = Date.parse(workspace.createdAt);
      if (!Number.isFinite(trialStartedAt)) {
        fail("CONFLICT", `Workspace ${workspace._id} has an invalid createdAt`);
      }
      const trialEndsAt = trialStartedAt + TRIAL_DURATION_MS;
      const expired = trialEndsAt <= now;
      const manualSuspension =
        workspace.status === "suspended" &&
        workspace.suspensionReason === undefined;
      await ctx.db.patch("workspaces", workspace._id, {
        trialStartedAt,
        trialEndsAt,
        subscriptionStatus: expired ? "expired" : "trial",
        status:
          expired && workspace.status === "active"
            ? "suspended"
            : workspace.status,
        suspensionReason: manualSuspension
          ? "manual"
          : expired && workspace.status === "active"
            ? "trial_expired"
            : workspace.suspensionReason,
        updatedAt: new Date(now).toISOString(),
      });
      await scheduleWorkspaceExpiry(ctx, workspace._id, trialEndsAt);
    }

    return {
      updated: workspaces.length,
      complete: workspaces.length < batchSize,
    };
  },
});

export const expireWorkspace = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    expectedExpiryAt: v.number(),
  },
  handler: async (ctx, args) => {
    const workspace = await ctx.db.get("workspaces", args.workspaceId);
    if (!workspace) return null;
    const expiry = expiryFor(workspace);
    if (
      expiry !== args.expectedExpiryAt ||
      workspace.suspensionReason === "manual"
    ) {
      return null;
    }
    if (expiry > Date.now()) {
      await scheduleWorkspaceExpiry(ctx, workspace._id, expiry);
      return null;
    }
    if (
      workspace.status === "suspended" &&
      workspace.subscriptionStatus === "expired"
    ) {
      return null;
    }

    const reason =
      workspace.paidUntilAt !== undefined
        ? "subscription_expired"
        : "trial_expired";
    await ctx.db.patch("workspaces", workspace._id, {
      status: "suspended",
      subscriptionStatus: "expired",
      suspensionReason: reason,
      updatedAt: new Date().toISOString(),
    });
    await ctx.db.insert("platformAdminLogs", {
      actorEmail: "system",
      workspaceId: workspace._id,
      workspaceName: workspace.name,
      action:
        reason === "trial_expired"
          ? "workspace.trial_expired"
          : "workspace.subscription_expired",
      createdAt: new Date().toISOString(),
    });
    return null;
  },
});

export const renewalContext = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    const user = await requireUser(ctx);
    if (!identity?.email) {
      fail("FORBIDDEN", "An email address is required to renew this workspace");
    }
    const employee = await ctx.db
      .query("employees")
      .withIndex("by_userId", (q) => q.eq("userId", user._id))
      .unique();
    if (!employee || employee.status !== "active" || !employee.workspaceId) {
      fail("FORBIDDEN", "An active workspace administrator is required");
    }
    const role = await ctx.db.get("roles", employee.roleId);
    if (!role || role.key !== "super_admin") {
      fail("FORBIDDEN", "Only the workspace administrator can renew it");
    }
    const workspace = await ctx.db.get("workspaces", employee.workspaceId);
    if (!workspace) fail("NOT_FOUND", "Workspace not found");
    if (workspace.suspensionReason === "manual") {
      fail(
        "FORBIDDEN",
        "This workspace is suspended by the platform administrator",
      );
    }
    const recentPayments = await ctx.db
      .query("workspaceSubscriptionPayments")
      .withIndex("by_workspaceId_and_createdAt", (q) =>
        q.eq("workspaceId", workspace._id),
      )
      .order("desc")
      .take(20);
    return {
      workspaceId: workspace._id,
      email: (user.email ?? identity.email).trim().toLowerCase(),
      pendingPayment: recentPayments.some(
        (payment) => payment.status === "pending",
      ),
    };
  },
});

export const recordMpesaRequest = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    phone: v.string(),
    checkoutRequestId: v.string(),
    initiatedByEmail: v.string(),
  },
  handler: async (ctx, args) => {
    const workspace = await ctx.db.get("workspaces", args.workspaceId);
    if (!workspace || workspace.suspensionReason === "manual") {
      fail("CONFLICT", "Workspace is not eligible for self-service renewal");
    }
    const duplicateCheckout = await ctx.db
      .query("workspaceSubscriptionPayments")
      .withIndex("by_checkoutRequestId", (q) =>
        q.eq("checkoutRequestId", args.checkoutRequestId),
      )
      .unique();
    if (duplicateCheckout) {
      fail("CONFLICT", "This M-Pesa request has already been recorded");
    }
    const prior = await ctx.db
      .query("workspaceSubscriptionPayments")
      .withIndex("by_workspaceId_and_createdAt", (q) =>
        q.eq("workspaceId", args.workspaceId),
      )
      .order("desc")
      .take(20);
    if (prior.some((payment) => payment.status === "pending")) {
      fail("CONFLICT", "A subscription payment is already pending");
    }
    return await ctx.db.insert("workspaceSubscriptionPayments", {
      workspaceId: args.workspaceId,
      amountCents: SUBSCRIPTION_PRICE_CENTS,
      method: "mpesa",
      status: "pending",
      initiatedByEmail: args.initiatedByEmail,
      phone: args.phone,
      checkoutRequestId: args.checkoutRequestId,
      createdAt: new Date().toISOString(),
    });
  },
});

export const pendingStkRequest = internalQuery({
  args: { checkoutRequestId: v.string() },
  handler: async (ctx, args) =>
    await ctx.db
      .query("workspaceSubscriptionPayments")
      .withIndex("by_checkoutRequestId", (q) =>
        q.eq("checkoutRequestId", args.checkoutRequestId),
      )
      .unique(),
});

export const completeStkRequest = internalMutation({
  args: {
    checkoutRequestId: v.string(),
    resultCode: v.number(),
    resultDescription: v.string(),
    receipt: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const payment = await ctx.db
      .query("workspaceSubscriptionPayments")
      .withIndex("by_checkoutRequestId", (q) =>
        q.eq("checkoutRequestId", args.checkoutRequestId),
      )
      .unique();
    if (!payment || payment.status !== "pending") return null;

    const completedAt = new Date().toISOString();
    if (args.resultCode !== 0 || !args.receipt) {
      await ctx.db.patch("workspaceSubscriptionPayments", payment._id, {
        status: "failed",
        resultDescription: args.resultDescription.slice(0, 300),
        completedAt,
      });
      return null;
    }
    if (payment.amountCents !== SUBSCRIPTION_PRICE_CENTS) {
      fail("CONFLICT", "Subscription payment amount is invalid");
    }
    const receipt = requireText(args.receipt, "M-Pesa receipt", 20)
      .toUpperCase()
      .replace(/\s/g, "");
    const duplicate = await ctx.db
      .query("workspaceSubscriptionPayments")
      .withIndex("by_reference", (q) => q.eq("reference", receipt))
      .first();
    const billingDuplicate = await ctx.db
      .query("billingPayments")
      .withIndex("by_referenceKey", (q) =>
        q.eq("referenceKey", `mpesa:${receipt}`),
      )
      .first();
    const washDuplicate = await ctx.db
      .query("payments")
      .withIndex("by_referenceKey", (q) =>
        q.eq("referenceKey", `mpesa:${receipt}`),
      )
      .first();
    if (duplicate || billingDuplicate || washDuplicate) {
      await ctx.db.patch("workspaceSubscriptionPayments", payment._id, {
        status: "failed",
        resultDescription: "M-Pesa receipt was already recorded",
        completedAt,
      });
      return null;
    }

    const workspace = await ctx.db.get("workspaces", payment.workspaceId);
    if (!workspace) {
      await ctx.db.patch("workspaceSubscriptionPayments", payment._id, {
        status: "failed",
        resultDescription: "Workspace no longer exists",
        completedAt,
      });
      return null;
    }
    await applyPaidPeriod(ctx, workspace);
    await ctx.db.patch("workspaceSubscriptionPayments", payment._id, {
      status: "succeeded",
      receipt,
      reference: receipt,
      resultDescription: args.resultDescription.slice(0, 300),
      completedAt,
    });
    await ctx.db.insert("platformAdminLogs", {
      actorEmail: payment.initiatedByEmail,
      workspaceId: workspace._id,
      workspaceName: workspace.name,
      action: "workspace.payment_confirmed",
      reason: `KSh 400 · M-Pesa ${receipt}`,
      createdAt: completedAt,
    });
    return null;
  },
});
