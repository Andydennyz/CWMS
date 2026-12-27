import { v } from "convex/values";
import { internalQuery, mutation } from "../_generated/server";
import { internal } from "../_generated/api";
import { requirePermission } from "../lib/access";
import { fail, optionalText } from "../lib/errors";
import { effectivePermissions } from "../shared/permissions";
import type { Id } from "../_generated/dataModel";

const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

async function assignedPickup(
  ctx: Parameters<typeof requirePermission>[0],
  stopId: Id<"carpetDeliveryStops">,
  employeeId: Id<"employees">,
) {
  const stop = await ctx.db.get("carpetDeliveryStops", stopId);
  if (!stop || stop.kind !== "pickup" || stop.status !== "pending") {
    fail("BAD_REQUEST", "Pickup proof can only be added to a pending pickup");
  }
  const run = await ctx.db.get("carpetDeliveryRuns", stop.runId);
  if (!run || run.driverEmployeeId !== employeeId) {
    fail("FORBIDDEN", "This pickup is not assigned to you");
  }
  const employee = await ctx.db.get("employees", employeeId);
  if (!employee || employee.branchId !== run.branchId) {
    fail("FORBIDDEN", "This pickup is not assigned to your branch");
  }
  return { stop, run };
}

export const generateUploadUrl = mutation({
  args: { stopId: v.id("carpetDeliveryStops") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.drive");
    const { stop, run } = await assignedPickup(
      ctx,
      args.stopId,
      staff.employee._id,
    );
    const uploadUrl = await ctx.storage.generateUploadUrl();
    const uploadTicketId = await ctx.db.insert("carpetDeliveryUploads", {
      stopId: stop._id,
      branchId: run.branchId,
      employeeId: staff.employee._id,
      expiresAt: Date.now() + 60 * 60 * 1000,
    });
    await ctx.scheduler.runAfter(
      60 * 60 * 1000,
      internal.carpet.delivery.expireUploadTicket,
      { uploadTicketId },
    );
    return { uploadUrl, uploadTicketId };
  },
});

export const attach = mutation({
  args: {
    stopId: v.id("carpetDeliveryStops"),
    uploadTicketId: v.id("carpetDeliveryUploads"),
    storageId: v.id("_storage"),
    caption: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.drive");
    const { stop, run } = await assignedPickup(
      ctx,
      args.stopId,
      staff.employee._id,
    );
    const ticket = await ctx.db.get(
      "carpetDeliveryUploads",
      args.uploadTicketId,
    );
    if (
      !ticket ||
      ticket.stopId !== stop._id ||
      ticket.employeeId !== staff.employee._id ||
      ticket.branchId !== run.branchId ||
      ticket.expiresAt <= Date.now()
    ) {
      fail("FORBIDDEN", "The photo upload authorization is invalid or expired");
    }
    const [metadata, existing, current] = await Promise.all([
      ctx.db.system.get("_storage", args.storageId),
      ctx.db
        .query("carpetDeliveryProofs")
        .withIndex("by_storageId", (q) => q.eq("storageId", args.storageId))
        .first(),
      ctx.db
        .query("carpetDeliveryProofs")
        .withIndex("by_stopId", (q) => q.eq("stopId", stop._id))
        .take(10),
    ]);
    if (!metadata || existing) {
      fail("BAD_REQUEST", "The uploaded photo is missing or already attached");
    }
    if (current.length >= 10) {
      fail("BAD_REQUEST", "A pickup can have up to 10 proof photos");
    }
    if (
      !metadata.contentType ||
      !IMAGE_TYPES.has(metadata.contentType) ||
      metadata.size <= 0 ||
      metadata.size > MAX_PHOTO_BYTES
    ) {
      await ctx.storage.delete(args.storageId);
      await ctx.db.delete("carpetDeliveryUploads", ticket._id);
      return {
        ok: false as const,
        message: "Photos must be JPEG, PNG, or WebP images no larger than 8 MB",
      };
    }
    await ctx.db.patch("carpetDeliveryUploads", ticket._id, {
      storageId: args.storageId,
    });
    const proofId = await ctx.db.insert("carpetDeliveryProofs", {
      stopId: stop._id,
      runId: run._id,
      orderId: stop.orderId,
      branchId: run.branchId,
      storageId: args.storageId,
      contentType: metadata.contentType,
      sizeBytes: metadata.size,
      caption: optionalText(args.caption, "Photo caption", 200),
      uploadedAt: new Date().toISOString(),
      uploadedByEmployeeId: staff.employee._id,
      uploadedByName: staff.employee.fullName,
    });
    await ctx.db.delete("carpetDeliveryUploads", ticket._id);
    return { ok: true as const, proofId };
  },
});

export const authorizeProof = internalQuery({
  args: {
    proofId: v.id("carpetDeliveryProofs"),
    tokenIdentifier: v.string(),
  },
  handler: async (ctx, args) => {
    const [user, proof] = await Promise.all([
      ctx.db
        .query("users")
        .withIndex("by_token", (q) =>
          q.eq("tokenIdentifier", args.tokenIdentifier),
        )
        .unique(),
      ctx.db.get("carpetDeliveryProofs", args.proofId),
    ]);
    if (!user || !proof) return null;
    const employee = await ctx.db
      .query("employees")
      .withIndex("by_userId", (q) => q.eq("userId", user._id))
      .unique();
    if (!employee || employee.status !== "active") return null;
    const role = await ctx.db.get("roles", employee.roleId);
    const run = await ctx.db.get("carpetDeliveryRuns", proof.runId);
    if (!role || !run) return null;
    const permissions = effectivePermissions(role);
    const branchAccess =
      permissions.includes("branches.all") ||
      employee.branchId === proof.branchId;
    const dispatcher = permissions.includes("carpets.dispatch") && branchAccess;
    const assignedDriver =
      permissions.includes("carpets.drive") &&
      run.driverEmployeeId === employee._id &&
      branchAccess;
    if (!dispatcher && !assignedDriver) return null;
    return { storageId: proof.storageId, contentType: proof.contentType };
  },
});
