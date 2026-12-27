import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
} from "../_generated/server";
import { internal } from "../_generated/api";
import { branchScope, requirePermission } from "../lib/access";
import { fail, optionalText } from "../lib/errors";
import { effectivePermissions } from "../shared/permissions";

const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export const generateUploadUrl = mutation({
  args: { carpetId: v.id("carpets") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.inspect");
    const carpet = await ctx.db.get("carpets", args.carpetId);
    if (!carpet) fail("NOT_FOUND", "Carpet not found");
    branchScope(staff, carpet.branchId);
    const uploadUrl = await ctx.storage.generateUploadUrl();
    const uploadTicketId = await ctx.db.insert("carpetPhotoUploads", {
      carpetId: carpet._id,
      branchId: carpet.branchId,
      employeeId: staff.employee._id,
      expiresAt: Date.now() + 60 * 60 * 1000,
    });
    await ctx.scheduler.runAfter(
      60 * 60 * 1000,
      internal.carpet.photos.expireUploadTicket,
      { uploadTicketId },
    );
    return { uploadUrl, uploadTicketId };
  },
});

export const attach = mutation({
  args: {
    carpetId: v.id("carpets"),
    uploadTicketId: v.id("carpetPhotoUploads"),
    storageId: v.id("_storage"),
    kind: v.union(v.literal("before"), v.literal("after")),
    caption: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.inspect");
    const carpet = await ctx.db.get("carpets", args.carpetId);
    if (!carpet) fail("NOT_FOUND", "Carpet not found");
    branchScope(staff, carpet.branchId);
    const ticket = await ctx.db.get("carpetPhotoUploads", args.uploadTicketId);
    if (
      !ticket ||
      ticket.employeeId !== staff.employee._id ||
      ticket.carpetId !== carpet._id ||
      ticket.branchId !== carpet.branchId ||
      ticket.expiresAt <= Date.now()
    ) {
      fail("FORBIDDEN", "The photo upload authorization is invalid or expired");
    }

    const [metadata, existing, currentPhotos] = await Promise.all([
      ctx.db.system.get("_storage", args.storageId),
      ctx.db
        .query("carpetPhotos")
        .withIndex("by_storageId", (q) => q.eq("storageId", args.storageId))
        .first(),
      ctx.db
        .query("carpetPhotos")
        .withIndex("by_carpetId", (q) => q.eq("carpetId", carpet._id))
        .take(30),
    ]);
    if (!metadata || existing) {
      fail("BAD_REQUEST", "The uploaded photo is missing or already attached");
    }
    if (currentPhotos.length >= 30) {
      fail("BAD_REQUEST", "A carpet can have up to 30 inspection photos");
    }
    if (
      !metadata.contentType ||
      !IMAGE_TYPES.has(metadata.contentType) ||
      metadata.size <= 0 ||
      metadata.size > MAX_PHOTO_BYTES
    ) {
      await ctx.storage.delete(args.storageId);
      await ctx.db.delete("carpetPhotoUploads", ticket._id);
      return {
        ok: false as const,
        message: "Photos must be JPEG, PNG, or WebP images no larger than 8 MB",
      };
    }
    await ctx.db.patch("carpetPhotoUploads", ticket._id, {
      storageId: args.storageId,
    });
    const caption = optionalText(args.caption, "Photo caption", 200);
    const uploadedAt = new Date().toISOString();
    const photoId = await ctx.db.insert("carpetPhotos", {
      carpetId: carpet._id,
      orderId: carpet.orderId,
      branchId: carpet.branchId,
      storageId: args.storageId,
      kind: args.kind,
      caption,
      contentType: metadata.contentType,
      sizeBytes: metadata.size,
      uploadedAt,
      uploadedByUserId: staff.user._id,
      uploadedByEmployeeId: staff.employee._id,
      uploadedByName: staff.employee.fullName,
    });
    await ctx.db.delete("carpetPhotoUploads", ticket._id);
    return { ok: true as const, photoId };
  },
});

export const expireUploadTicket = internalMutation({
  args: { uploadTicketId: v.id("carpetPhotoUploads") },
  handler: async (ctx, args) => {
    const ticket = await ctx.db.get("carpetPhotoUploads", args.uploadTicketId);
    if (!ticket || ticket.expiresAt > Date.now()) return;
    const storageId = ticket.storageId;
    if (storageId) {
      const photo = await ctx.db
        .query("carpetPhotos")
        .withIndex("by_storageId", (q) => q.eq("storageId", storageId))
        .first();
      if (!photo) await ctx.storage.delete(storageId);
    }
    await ctx.db.delete("carpetPhotoUploads", ticket._id);
  },
});

export const authorizePhoto = internalQuery({
  args: {
    photoId: v.id("carpetPhotos"),
    tokenIdentifier: v.string(),
  },
  handler: async (ctx, args) => {
    const [user, photo] = await Promise.all([
      ctx.db
        .query("users")
        .withIndex("by_token", (q) =>
          q.eq("tokenIdentifier", args.tokenIdentifier),
        )
        .unique(),
      ctx.db.get("carpetPhotos", args.photoId),
    ]);
    if (!user || !photo) return null;
    const employee = await ctx.db
      .query("employees")
      .withIndex("by_userId", (q) => q.eq("userId", user._id))
      .unique();
    if (!employee || employee.status !== "active") return null;
    const role = await ctx.db.get("roles", employee.roleId);
    if (!role) return null;
    const permissions = effectivePermissions(role);
    if (!permissions.includes("carpets.view")) return null;
    if (
      !permissions.includes("branches.all") &&
      employee.branchId !== photo.branchId
    ) {
      return null;
    }
    return {
      storageId: photo.storageId,
      contentType: photo.contentType,
    };
  },
});
