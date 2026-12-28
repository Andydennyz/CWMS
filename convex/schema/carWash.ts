import { defineTable } from "convex/server";
import { v } from "convex/values";

export const stageValidator = v.object({
  key: v.string(),
  label: v.string(),
  enabled: v.boolean(),
});

export const sizeValidator = v.object({ key: v.string(), label: v.string() });

export const commissionSchemeValidator = v.object({
  mode: v.union(
    v.literal("none"),
    v.literal("per_service"),
    v.literal("percent"),
    v.literal("per_vehicle"),
  ),
  percentBps: v.number(),
  perVehicleCents: v.number(),
});

export const commissionRateMode = v.union(
  v.literal("none"),
  v.literal("percent"),
  v.literal("per_vehicle"),
);

export const serviceKind = v.union(
  v.literal("service"),
  v.literal("package"),
  v.literal("addon"),
);
export const pricingType = v.union(v.literal("fixed"), v.literal("by_size"));
export const serviceCommission = v.union(
  v.literal("none"),
  v.literal("fixed"),
  v.literal("percent"),
);

/** Copied onto the job, so later price changes never rewrite past jobs. */
export const jobItem = v.object({
  serviceId: v.id("washServices"),
  name: v.string(),
  kind: serviceKind,
  priceCents: v.number(),
  durationMinutes: v.number(),
  commissionType: serviceCommission,
  commissionValue: v.number(),
});

export const jobStatus = v.union(
  v.literal("open"),
  v.literal("collected"),
  v.literal("cancelled"),
);

export const paymentStatus = v.union(
  v.literal("unpaid"),
  v.literal("partial"),
  v.literal("paid"),
  v.literal("credit"),
);

export const carWashTables = {
  vehicles: defineTable({
    workspaceId: v.optional(v.id("workspaces")),
    customerId: v.id("customers"),
    plate: v.string(),
    plateNormalized: v.string(),
    make: v.string(),
    model: v.optional(v.string()),
    color: v.optional(v.string()),
    size: v.string(),
  })
    .index("by_plateNormalized", ["plateNormalized"])
    .index("by_workspaceId_and_plateNormalized", [
      "workspaceId",
      "plateNormalized",
    ])
    .index("by_customerId", ["customerId"]),

  washServices: defineTable({
    workspaceId: v.optional(v.id("workspaces")),
    name: v.string(),
    description: v.optional(v.string()),
    kind: serviceKind,
    pricing: pricingType,
    priceCents: v.optional(v.number()),
    sizePrices: v.optional(v.record(v.string(), v.number())),
    durationMinutes: v.number(),
    includes: v.array(v.id("washServices")),
    commissionType: serviceCommission,
    commissionValue: v.number(),
    active: v.boolean(),
  })
    // Keep creation-time ordering for service lists; the compound index orders by name.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_workspaceId", ["workspaceId"])
    .index("by_workspaceId_and_name", ["workspaceId", "name"]),

  washBays: defineTable({
    workspaceId: v.optional(v.id("workspaces")),
    branchId: v.id("branches"),
    name: v.string(),
    maintenance: v.boolean(),
    // Set while a job holds the bay; this is what prevents double assignment.
    currentJobId: v.optional(v.id("washJobs")),
  })
    .index("by_branchId", ["branchId"])
    .index("by_workspaceId", ["workspaceId"]),

  washSettings: defineTable({
    workspaceId: v.optional(v.id("workspaces")),
    stages: v.array(stageValidator),
    sizes: v.array(sizeValidator),
    commission: commissionSchemeValidator,
  }).index("by_workspaceId", ["workspaceId"]),

  washCommissionRates: defineTable({
    workspaceId: v.optional(v.id("workspaces")),
    employeeId: v.id("employees"),
    mode: commissionRateMode,
    value: v.number(),
  })
    .index("by_employeeId", ["employeeId"])
    .index("by_workspaceId", ["workspaceId"]),

  washJobs: defineTable({
    workspaceId: v.optional(v.id("workspaces")),
    number: v.string(),
    branchId: v.id("branches"),
    customerId: v.id("customers"),
    vehicleId: v.id("vehicles"),
    // Snapshots, so the queue reads one table.
    customerName: v.string(),
    customerPhone: v.string(),
    plate: v.string(),
    vehicleLabel: v.string(),
    size: v.string(),

    items: v.array(jobItem),
    subtotalCents: v.number(),
    discountCents: v.number(),
    discountReason: v.optional(v.string()),
    totalCents: v.number(),
    paidCents: v.number(),
    paymentStatus,
    owing: v.boolean(), // collected with money still due

    status: jobStatus,
    stage: v.string(),
    attendantId: v.optional(v.id("employees")),
    attendantName: v.optional(v.string()),
    bayId: v.optional(v.id("washBays")),
    bayName: v.optional(v.string()),
    condition: v.optional(v.string()),
    instructions: v.optional(v.string()),

    arrivedAt: v.string(),
    startedAt: v.optional(v.string()),
    passedAt: v.optional(v.string()),
    inspectedByName: v.optional(v.string()),
    inspectionNotes: v.optional(v.string()),
    creditReason: v.optional(v.string()),
    creditByName: v.optional(v.string()),
    collectedAt: v.optional(v.string()),
    collectedByName: v.optional(v.string()),
    releasedByName: v.optional(v.string()),
    rating: v.optional(v.number()),
    ratingComment: v.optional(v.string()),
    cancelReason: v.optional(v.string()),
  })
    .index("by_number", ["number"])
    .index("by_workspaceId_and_number", ["workspaceId", "number"])
    // Workspace job history and open-job queries use creation-time ordering.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_workspaceId", ["workspaceId"])
    .index("by_workspaceId_and_status", ["workspaceId", "status"])
    .index("by_status_and_branchId", ["status", "branchId"])
    .index("by_branchId_and_arrivedAt", ["branchId", "arrivedAt"])
    // Keep creation-time ordering for existing branch job lists.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_branchId", ["branchId"])
    // Kept alongside the next index because it orders a customer's jobs by date.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_customerId", ["customerId"])
    .index("by_customerId_and_owing", ["customerId", "owing"])
    .index("by_vehicleId_and_status", ["vehicleId", "status"])
    .index("by_owing_and_branchId", ["owing", "branchId"]),

  // One row per released job: the source for performance and commission.
  washWork: defineTable({
    workspaceId: v.optional(v.id("workspaces")),
    employeeId: v.id("employees"),
    employeeName: v.string(),
    jobId: v.id("washJobs"),
    branchId: v.id("branches"),
    day: v.string(), // YYYY-MM-DD in Africa/Nairobi
    commissionCents: v.number(),
    minutes: v.optional(v.number()),
    rating: v.optional(v.number()),
  })
    .index("by_day", ["day"])
    .index("by_workspaceId_and_day", ["workspaceId", "day"])
    .index("by_branchId_and_day", ["branchId", "day"])
    .index("by_employeeId_and_day", ["employeeId", "day"]),
};
