import { defineTable } from "convex/server";
import { v } from "convex/values";

export const deliveryRunStatus = v.union(
  v.literal("planned"),
  v.literal("assigned"),
  v.literal("in_progress"),
  v.literal("completed"),
);

export const deliveryStopKind = v.union(
  v.literal("pickup"),
  v.literal("delivery"),
);

export const deliveryStopStatus = v.union(
  v.literal("pending"),
  v.literal("driver_completed"),
  v.literal("customer_confirmed"),
  v.literal("customer_issue"),
  v.literal("manager_overridden"),
);

export const carpetDeliveryTables = {
  carpetFleetVehicles: defineTable({
    branchId: v.id("branches"),
    registration: v.string(),
    registrationNormalized: v.string(),
    make: v.string(),
    model: v.optional(v.string()),
    active: v.boolean(),
    createdAt: v.string(),
  })
    // Fleet lists use creation-time order; the compound index is for uniqueness checks.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_branchId", ["branchId"])
    .index("by_branchId_and_registrationNormalized", [
      "branchId",
      "registrationNormalized",
    ])
    .index("by_registrationNormalized", ["registrationNormalized"]),

  carpetFleetServiceRecords: defineTable({
    branchId: v.id("branches"),
    vehicleId: v.id("carpetFleetVehicles"),
    serviceDate: v.string(),
    description: v.string(),
    odometerKm: v.optional(v.number()),
    costCents: v.optional(v.number()),
    nextServiceDate: v.optional(v.string()),
    createdAt: v.string(),
    createdByName: v.string(),
  })
    .index("by_vehicleId", ["vehicleId"])
    .index("by_branchId", ["branchId"]),

  carpetDeliveryRuns: defineTable({
    branchId: v.id("branches"),
    serviceDate: v.string(),
    label: v.optional(v.string()),
    status: deliveryRunStatus,
    driverEmployeeId: v.optional(v.id("employees")),
    driverName: v.optional(v.string()),
    vehicleId: v.optional(v.id("carpetFleetVehicles")),
    vehicleRegistration: v.optional(v.string()),
    createdAt: v.string(),
    createdByUserId: v.id("users"),
    createdByName: v.string(),
  })
    .index("by_branchId_and_serviceDate", ["branchId", "serviceDate"])
    .index("by_driverEmployeeId_and_serviceDate", [
      "driverEmployeeId",
      "serviceDate",
    ]),

  carpetDeliveryStops: defineTable({
    runId: v.id("carpetDeliveryRuns"),
    orderId: v.id("carpetOrders"),
    branchId: v.id("branches"),
    kind: deliveryStopKind,
    sequence: v.number(),
    location: v.string(),
    status: deliveryStopStatus,
    expectedCarpetCount: v.number(),
    actualCarpetCount: v.optional(v.number()),
    driverNote: v.optional(v.string()),
    driverCompletedAt: v.optional(v.string()),
    driverCompletedByEmployeeId: v.optional(v.id("employees")),
    driverCompletedByName: v.optional(v.string()),
    customerTokenHash: v.optional(v.string()),
    customerTokenExpiresAt: v.optional(v.number()),
    customerRespondedAt: v.optional(v.string()),
    customerName: v.optional(v.string()),
    customerNote: v.optional(v.string()),
    managerOverrideAt: v.optional(v.string()),
    managerOverrideByName: v.optional(v.string()),
    managerOverrideReason: v.optional(v.string()),
    createdAt: v.string(),
  })
    .index("by_runId_and_sequence", ["runId", "sequence"])
    .index("by_orderId_and_kind", ["orderId", "kind"])
    .index("by_customerTokenHash", ["customerTokenHash"])
    .index("by_branchId", ["branchId"]),

  carpetDeliveryProofs: defineTable({
    stopId: v.id("carpetDeliveryStops"),
    runId: v.id("carpetDeliveryRuns"),
    orderId: v.id("carpetOrders"),
    branchId: v.id("branches"),
    storageId: v.id("_storage"),
    contentType: v.string(),
    sizeBytes: v.number(),
    caption: v.optional(v.string()),
    uploadedAt: v.string(),
    uploadedByEmployeeId: v.id("employees"),
    uploadedByName: v.string(),
  })
    .index("by_stopId", ["stopId"])
    .index("by_storageId", ["storageId"])
    .index("by_branchId", ["branchId"]),

  carpetDeliveryUploads: defineTable({
    stopId: v.id("carpetDeliveryStops"),
    branchId: v.id("branches"),
    employeeId: v.id("employees"),
    storageId: v.optional(v.id("_storage")),
    expiresAt: v.number(),
  }).index("by_employeeId", ["employeeId"]),
};
