import { v, type Infer } from "convex/values";
import { mutation, query, type QueryCtx } from "../_generated/server";
import { requirePermission } from "../lib/access";
import { logAudit } from "../lib/audit";
import { washSettings } from "../lib/carWash";
import { fail, optionalText, requireText } from "../lib/errors";
import { normalizePlate } from "../shared/carWash";

export const vehicleFields = v.object({
  plate: v.string(),
  make: v.string(),
  model: v.optional(v.string()),
  color: v.optional(v.string()),
  size: v.string(),
});

export async function cleanVehicle(ctx: QueryCtx, input: Infer<typeof vehicleFields>) {
  const plate = requireText(input.plate, "Registration number", 15).toUpperCase();
  const plateNormalized = normalizePlate(plate);
  if (plateNormalized.length < 3) fail("BAD_REQUEST", "Enter a valid registration number");
  const { sizes } = await washSettings(ctx);
  if (!sizes.some((s) => s.key === input.size)) fail("BAD_REQUEST", "Choose a vehicle size");
  return {
    plate,
    plateNormalized,
    make: requireText(input.make, "Make", 40),
    model: optionalText(input.model, "Model", 40),
    color: optionalText(input.color, "Color", 30),
    size: input.size,
  };
}

/** Exact plate lookup for check-in. */
export const findByPlate = query({
  args: { plate: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, "washes.operate");
    const plate = normalizePlate(args.plate);
    if (plate.length < 3) return null;
    const vehicle = await ctx.db
      .query("vehicles")
      .withIndex("by_plateNormalized", (q) => q.eq("plateNormalized", plate))
      .first();
    if (!vehicle) return null;
    const customer = await ctx.db.get("customers", vehicle.customerId);
    const openJob = await ctx.db
      .query("washJobs")
      .withIndex("by_vehicleId_and_status", (q) => q.eq("vehicleId", vehicle._id).eq("status", "open"))
      .first();
    return {
      vehicle,
      customer: customer
        ? { _id: customer._id, fullName: customer.fullName, phone: customer.phone }
        : null,
      openJob: openJob ? { _id: openJob._id, number: openJob.number } : null,
    };
  },
});

/** Adds a further vehicle to a customer from their profile. */
export const add = mutation({
  args: { customerId: v.id("customers"), vehicle: vehicleFields },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "washes.operate");
    const customer = await ctx.db.get("customers", args.customerId);
    if (!customer) fail("NOT_FOUND", "Customer not found");
    const fields = await cleanVehicle(ctx, args.vehicle);
    const taken = await ctx.db
      .query("vehicles")
      .withIndex("by_plateNormalized", (q) => q.eq("plateNormalized", fields.plateNormalized))
      .first();
    if (taken) fail("CONFLICT", `${fields.plate} is already registered`);
    const vehicleId = await ctx.db.insert("vehicles", { ...fields, customerId: args.customerId });
    await logAudit(ctx, staff, {
      action: "vehicle.created",
      entityType: "vehicle",
      entityId: vehicleId,
      summary: `Added ${fields.plate} to ${customer.fullName}`,
      branchId: customer.branchId,
    });
    return vehicleId;
  },
});
