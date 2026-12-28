import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { branchScope, requirePermission } from "../lib/access";
import { logAudit } from "../lib/audit";
import { fail, optionalText, requireText } from "../lib/errors";
import { isDay } from "../shared/time";

export const vehicles = query({
  args: { branchId: v.id("branches") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.dispatch");
    branchScope(staff, args.branchId);
    return await ctx.db
      .query("carpetFleetVehicles")
      .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
      .order("desc")
      .take(100);
  },
});

export const saveVehicle = mutation({
  args: {
    branchId: v.id("branches"),
    vehicleId: v.optional(v.id("carpetFleetVehicles")),
    registration: v.string(),
    make: v.string(),
    model: v.optional(v.string()),
    active: v.boolean(),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.dispatch");
    branchScope(staff, args.branchId);
    const registration = requireText(args.registration, "Registration", 15)
      .replace(/\s+/g, " ")
      .toUpperCase();
    const registrationNormalized = registration.replace(/[\s-]/g, "");
    if (registrationNormalized.length < 3) {
      fail("BAD_REQUEST", "Enter a valid vehicle registration");
    }
    const make = requireText(args.make, "Make", 40);
    const model = optionalText(args.model, "Model", 40);
    const duplicate = await ctx.db
      .query("carpetFleetVehicles")
      .withIndex("by_branchId_and_registrationNormalized", (q) =>
        q
          .eq("branchId", args.branchId)
          .eq("registrationNormalized", registrationNormalized),
      )
      .first();
    if (duplicate && duplicate._id !== args.vehicleId) {
      fail("CONFLICT", `${registration} is already registered`);
    }

    if (args.vehicleId) {
      const vehicle = await ctx.db.get("carpetFleetVehicles", args.vehicleId);
      if (!vehicle || vehicle.branchId !== args.branchId) {
        fail("NOT_FOUND", "Fleet vehicle not found in this branch");
      }
      await ctx.db.patch("carpetFleetVehicles", vehicle._id, {
        registration,
        registrationNormalized,
        make,
        model,
        active: args.active,
      });
      await logAudit(ctx, staff, {
        action: "carpetDelivery.vehicleUpdated",
        entityType: "vehicle",
        entityId: vehicle._id,
        summary: `Updated fleet vehicle ${registration}`,
        branchId: args.branchId,
      });
      return vehicle._id;
    }

    const vehicleId = await ctx.db.insert("carpetFleetVehicles", {
      branchId: args.branchId,
      registration,
      registrationNormalized,
      make,
      model,
      active: args.active,
      createdAt: new Date().toISOString(),
    });
    await logAudit(ctx, staff, {
      action: "carpetDelivery.vehicleCreated",
      entityType: "vehicle",
      entityId: vehicleId,
      summary: `Added fleet vehicle ${registration}`,
      branchId: args.branchId,
    });
    return vehicleId;
  },
});

export const serviceHistory = query({
  args: { vehicleId: v.id("carpetFleetVehicles") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.dispatch");
    const vehicle = await ctx.db.get("carpetFleetVehicles", args.vehicleId);
    if (!vehicle) fail("NOT_FOUND", "Fleet vehicle not found");
    branchScope(staff, vehicle.branchId);
    return await ctx.db
      .query("carpetFleetServiceRecords")
      .withIndex("by_vehicleId", (q) => q.eq("vehicleId", vehicle._id))
      .order("desc")
      .take(100);
  },
});

export const addServiceRecord = mutation({
  args: {
    vehicleId: v.id("carpetFleetVehicles"),
    serviceDate: v.string(),
    description: v.string(),
    odometerKm: v.optional(v.number()),
    costCents: v.optional(v.number()),
    nextServiceDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.dispatch");
    const vehicle = await ctx.db.get("carpetFleetVehicles", args.vehicleId);
    if (!vehicle) fail("NOT_FOUND", "Fleet vehicle not found");
    branchScope(staff, vehicle.branchId);
    if (!isDay(args.serviceDate))
      fail("BAD_REQUEST", "Choose a valid service date");
    if (args.nextServiceDate && !isDay(args.nextServiceDate)) {
      fail("BAD_REQUEST", "Choose a valid next service date");
    }
    if (
      args.odometerKm !== undefined &&
      (!Number.isSafeInteger(args.odometerKm) || args.odometerKm < 0)
    ) {
      fail("BAD_REQUEST", "Odometer must be a non-negative whole number");
    }
    if (
      args.costCents !== undefined &&
      (!Number.isSafeInteger(args.costCents) || args.costCents < 0)
    ) {
      fail("BAD_REQUEST", "Service cost must be a non-negative whole number");
    }
    const description = requireText(
      args.description,
      "Service description",
      500,
    );
    const recordId = await ctx.db.insert("carpetFleetServiceRecords", {
      branchId: vehicle.branchId,
      vehicleId: vehicle._id,
      serviceDate: args.serviceDate,
      description,
      odometerKm: args.odometerKm,
      costCents: args.costCents,
      nextServiceDate: args.nextServiceDate,
      createdAt: new Date().toISOString(),
      createdByName: staff.employee.fullName,
    });
    await logAudit(ctx, staff, {
      action: "carpetDelivery.vehicleServiceRecorded",
      entityType: "vehicle",
      entityId: vehicle._id,
      summary: `Recorded service for ${vehicle.registration}: ${description}`,
      branchId: vehicle.branchId,
    });
    return recordId;
  },
});
