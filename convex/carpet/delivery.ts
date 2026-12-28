import { v } from "convex/values";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
} from "../_generated/server";
import { branchScope, requirePermission, requireStaff } from "../lib/access";
import { logAudit } from "../lib/audit";
import { fail, optionalText, requireText } from "../lib/errors";
import { publicAppLink, queueCustomerNotification } from "../lib/notifications";
import { effectivePermissions } from "../shared/permissions";
import { hashQuoteToken, newQuoteToken } from "../shared/carpetQuote";
import { isDay } from "../shared/time";
import { deliveryStopKind } from "../schema/carpetDelivery";
import type { Id } from "../_generated/dataModel";

const LINK_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const TOKEN_PATTERN = /^[a-f0-9]{64}$/;

async function queueStopNotification(
  ctx: MutationCtx,
  stop: {
    _id: Id<"carpetDeliveryStops">;
    branchId: Id<"branches">;
    kind: "pickup" | "delivery";
  },
  order: {
    _id: Id<"carpetOrders">;
    customerId: Id<"customers">;
    customerName: string;
    number: string;
  },
  token: string,
  tokenHash: string,
) {
  const confirmationLink = publicAppLink(`/carpet-delivery/${token}`);
  await queueCustomerNotification(ctx, {
    branchId: stop.branchId,
    customerId: order.customerId,
    eventKey: "pickup_delivery",
    sourceId: stop._id,
    idempotencyKey: `pickup_delivery:${stop._id}:${tokenHash}`,
    variables: {
      customerName: order.customerName,
      orderNumber: order.number,
      stopKind: stop.kind,
      confirmationUrl: confirmationLink.href,
    },
    linkError: confirmationLink.error,
  });
}

async function updateRunStatus(
  ctx: MutationCtx,
  runId: Id<"carpetDeliveryRuns">,
) {
  const stops = await ctx.db
    .query("carpetDeliveryStops")
    .withIndex("by_runId_and_sequence", (q) => q.eq("runId", runId))
    .take(50);
  const complete =
    stops.length > 0 &&
    stops.every((stop) =>
      ["customer_confirmed", "manager_overridden"].includes(stop.status),
    );
  await ctx.db.patch("carpetDeliveryRuns", runId, {
    status: complete ? "completed" : "in_progress",
  });
}

async function assertDriver(
  ctx: Parameters<typeof requirePermission>[0],
  employeeId: Id<"employees">,
  branchId: Id<"branches">,
) {
  const employee = await ctx.db.get("employees", employeeId);
  if (
    !employee ||
    employee.status !== "active" ||
    !employee.userId ||
    employee.branchId !== branchId
  ) {
    fail(
      "BAD_REQUEST",
      "Choose an active, signed-in driver assigned to this branch",
    );
  }
  const role = await ctx.db.get("roles", employee.roleId);
  if (!role || !effectivePermissions(role).includes("carpets.drive")) {
    fail(
      "BAD_REQUEST",
      "The selected employee does not have the Driver role permission",
    );
  }
  return employee;
}

export const drivers = query({
  args: { branchId: v.id("branches") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.dispatch");
    branchScope(staff, args.branchId);
    const employees = await ctx.db
      .query("employees")
      .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
      .take(100);
    const matches = await Promise.all(
      employees
        .filter((employee) => employee.status === "active" && employee.userId)
        .map(async (employee) => {
          const role = await ctx.db.get("roles", employee.roleId);
          return role && effectivePermissions(role).includes("carpets.drive")
            ? {
                _id: employee._id,
                fullName: employee.fullName,
                number: employee.number,
              }
            : null;
        }),
    );
    return matches.filter((employee) => employee !== null);
  },
});

export const orderOptions = query({
  args: { branchId: v.id("branches"), kind: deliveryStopKind },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.dispatch");
    branchScope(staff, args.branchId);
    const orders = await ctx.db
      .query("carpetOrders")
      .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
      .order("desc")
      .take(60);
    const eligible = [];
    for (const order of orders) {
      const existing = await ctx.db
        .query("carpetDeliveryStops")
        .withIndex("by_orderId_and_kind", (q) =>
          q.eq("orderId", order._id).eq("kind", args.kind),
        )
        .first();
      if (existing) continue;
      if (args.kind === "delivery") {
        const carpets = await ctx.db
          .query("carpets")
          .withIndex("by_orderId", (q) => q.eq("orderId", order._id))
          .take(30);
        if (
          carpets.length !== order.carpetCount ||
          carpets.some((carpet) => carpet.stageKey !== "ready")
        ) {
          continue;
        }
      }
      eligible.push({
        _id: order._id,
        number: order.number,
        customerName: order.customerName,
        location:
          args.kind === "pickup"
            ? order.pickupLocation
            : order.deliveryLocation,
        carpetCount: order.carpetCount,
        expectedCompletionDate: order.expectedCompletionDate,
      });
    }
    return eligible;
  },
});

export const board = query({
  args: {
    branchId: v.id("branches"),
    serviceDate: v.string(),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.dispatch");
    branchScope(staff, args.branchId);
    if (!isDay(args.serviceDate))
      fail("BAD_REQUEST", "Choose a valid run date");
    const runs = await ctx.db
      .query("carpetDeliveryRuns")
      .withIndex("by_branchId_and_serviceDate", (q) =>
        q.eq("branchId", args.branchId).eq("serviceDate", args.serviceDate),
      )
      .order("asc")
      .take(50);
    return await Promise.all(
      runs.map(async (run) => {
        const stops = await ctx.db
          .query("carpetDeliveryStops")
          .withIndex("by_runId_and_sequence", (q) => q.eq("runId", run._id))
          .order("asc")
          .take(50);
        return {
          ...run,
          stops: await Promise.all(
            stops.map(async (stop) => {
              const order = await ctx.db.get("carpetOrders", stop.orderId);
              return {
                ...stop,
                order: order
                  ? {
                      _id: order._id,
                      number: order.number,
                      customerName: order.customerName,
                      customerPhone: order.customerPhone,
                    }
                  : null,
                proofs: await ctx.db
                  .query("carpetDeliveryProofs")
                  .withIndex("by_stopId", (q) => q.eq("stopId", stop._id))
                  .take(10),
              };
            }),
          ),
        };
      }),
    );
  },
});

export const createRun = mutation({
  args: {
    branchId: v.id("branches"),
    serviceDate: v.string(),
    label: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.dispatch");
    branchScope(staff, args.branchId);
    if (!isDay(args.serviceDate))
      fail("BAD_REQUEST", "Choose a valid run date");
    const branch = await ctx.db.get("branches", args.branchId);
    if (!branch?.active) fail("BAD_REQUEST", "Choose an active branch");
    const label = optionalText(args.label, "Run label", 80);
    const createdAt = new Date().toISOString();
    const runId = await ctx.db.insert("carpetDeliveryRuns", {
      branchId: args.branchId,
      serviceDate: args.serviceDate,
      label,
      status: "planned",
      createdAt,
      createdByUserId: staff.user._id,
      createdByName: staff.employee.fullName,
    });
    await logAudit(ctx, staff, {
      action: "carpetDelivery.runCreated",
      entityType: "carpetDelivery",
      entityId: runId,
      summary: `Created carpet delivery run for ${args.serviceDate}`,
      branchId: args.branchId,
    });
    return runId;
  },
});

export const assignRun = mutation({
  args: {
    runId: v.id("carpetDeliveryRuns"),
    driverEmployeeId: v.union(v.id("employees"), v.null()),
    vehicleId: v.union(v.id("carpetFleetVehicles"), v.null()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.dispatch");
    const run = await ctx.db.get("carpetDeliveryRuns", args.runId);
    if (!run) fail("NOT_FOUND", "Delivery run not found");
    branchScope(staff, run.branchId);
    if (run.status === "completed") {
      fail("CONFLICT", "A completed run cannot be reassigned");
    }
    const driver =
      args.driverEmployeeId === null
        ? null
        : await assertDriver(ctx, args.driverEmployeeId, run.branchId);
    const vehicle =
      args.vehicleId === null
        ? null
        : await ctx.db.get("carpetFleetVehicles", args.vehicleId);
    if (vehicle && (vehicle.branchId !== run.branchId || !vehicle.active)) {
      fail("BAD_REQUEST", "Choose an active vehicle from this branch");
    }
    const status = driver ? "assigned" : "planned";
    await ctx.db.patch("carpetDeliveryRuns", run._id, {
      driverEmployeeId: driver?._id,
      driverName: driver?.fullName,
      vehicleId: vehicle?._id,
      vehicleRegistration: vehicle?.registration,
      status,
    });
    await logAudit(ctx, staff, {
      action: "carpetDelivery.runAssigned",
      entityType: "carpetDelivery",
      entityId: run._id,
      summary: `Assigned run to ${driver?.fullName ?? "no driver"}${vehicle ? ` with ${vehicle.registration}` : ""}`,
      branchId: run.branchId,
    });
  },
});

export const addStop = mutation({
  args: {
    runId: v.id("carpetDeliveryRuns"),
    orderId: v.id("carpetOrders"),
    kind: deliveryStopKind,
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.dispatch");
    const run = await ctx.db.get("carpetDeliveryRuns", args.runId);
    if (!run) fail("NOT_FOUND", "Delivery run not found");
    branchScope(staff, run.branchId);
    if (run.status === "completed") {
      fail("CONFLICT", "Cannot add a stop to a completed run");
    }
    const order = await ctx.db.get("carpetOrders", args.orderId);
    if (!order || order.branchId !== run.branchId) {
      fail("BAD_REQUEST", "Choose an order from this branch");
    }
    const prior = await ctx.db
      .query("carpetDeliveryStops")
      .withIndex("by_orderId_and_kind", (q) =>
        q.eq("orderId", order._id).eq("kind", args.kind),
      )
      .first();
    if (prior) {
      fail("CONFLICT", "This order already has a stop of that type");
    }
    if (args.kind === "delivery") {
      const carpets = await ctx.db
        .query("carpets")
        .withIndex("by_orderId", (q) => q.eq("orderId", order._id))
        .take(30);
      if (
        carpets.length !== order.carpetCount ||
        carpets.some((carpet) => carpet.stageKey !== "ready")
      ) {
        fail(
          "BAD_REQUEST",
          "All carpets must pass quality control before delivery",
        );
      }
    }
    const stops = await ctx.db
      .query("carpetDeliveryStops")
      .withIndex("by_runId_and_sequence", (q) => q.eq("runId", run._id))
      .take(50);
    if (stops.length >= 50)
      fail("BAD_REQUEST", "A run can have up to 50 stops");
    let expectedCarpetCount = order.carpetCount;
    if (args.kind === "delivery") {
      const pickup = await ctx.db
        .query("carpetDeliveryStops")
        .withIndex("by_orderId_and_kind", (q) =>
          q.eq("orderId", order._id).eq("kind", "pickup"),
        )
        .first();
      if (
        pickup?.status === "driver_completed" &&
        pickup.actualCarpetCount !== undefined
      ) {
        expectedCarpetCount = pickup.actualCarpetCount;
      }
    }
    const stopId = await ctx.db.insert("carpetDeliveryStops", {
      runId: run._id,
      orderId: order._id,
      branchId: run.branchId,
      kind: args.kind,
      sequence: stops.length + 1,
      location:
        args.kind === "pickup" ? order.pickupLocation : order.deliveryLocation,
      status: "pending",
      expectedCarpetCount,
      createdAt: new Date().toISOString(),
    });
    await logAudit(ctx, staff, {
      action: "carpetDelivery.stopAdded",
      entityType: "carpetDelivery",
      entityId: stopId,
      summary: `Added ${args.kind} stop for ${order.number}`,
      branchId: run.branchId,
    });
    return stopId;
  },
});

export const myRuns = query({
  args: { serviceDate: v.string() },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.drive");
    if (!isDay(args.serviceDate))
      fail("BAD_REQUEST", "Choose a valid run date");
    const runs = await ctx.db
      .query("carpetDeliveryRuns")
      .withIndex("by_driverEmployeeId_and_serviceDate", (q) =>
        q
          .eq("driverEmployeeId", staff.employee._id)
          .eq("serviceDate", args.serviceDate),
      )
      .order("asc")
      .take(30);
    return await Promise.all(
      runs.map(async (run) => {
        branchScope(staff, run.branchId);
        const stops = await ctx.db
          .query("carpetDeliveryStops")
          .withIndex("by_runId_and_sequence", (q) => q.eq("runId", run._id))
          .order("asc")
          .take(50);
        return {
          ...run,
          stops: await Promise.all(
            stops.map(async (stop) => {
              const order = await ctx.db.get("carpetOrders", stop.orderId);
              return {
                ...stop,
                order: order
                  ? {
                      _id: order._id,
                      number: order.number,
                      customerName: order.customerName,
                      customerPhone: order.customerPhone,
                    }
                  : null,
                proofs: await ctx.db
                  .query("carpetDeliveryProofs")
                  .withIndex("by_stopId", (q) => q.eq("stopId", stop._id))
                  .take(10),
              };
            }),
          ),
        };
      }),
    );
  },
});

export const completeStop = mutation({
  args: {
    stopId: v.id("carpetDeliveryStops"),
    actualCarpetCount: v.optional(v.number()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.drive");
    const stop = await ctx.db.get("carpetDeliveryStops", args.stopId);
    if (!stop) fail("NOT_FOUND", "Delivery stop not found");
    const run = await ctx.db.get("carpetDeliveryRuns", stop.runId);
    if (
      !run ||
      run.driverEmployeeId !== staff.employee._id ||
      run.branchId !== staff.employee.branchId
    ) {
      fail("FORBIDDEN", "This stop is not assigned to you");
    }
    if (stop.status !== "pending") {
      fail("CONFLICT", "This stop is no longer pending");
    }
    const order = await ctx.db.get("carpetOrders", stop.orderId);
    if (!order) fail("NOT_FOUND", "Carpet order not found");
    const note = optionalText(args.note, "Stop note", 500);
    if (stop.kind === "pickup") {
      const count = args.actualCarpetCount;
      if (
        count === undefined ||
        !Number.isInteger(count) ||
        count < 1 ||
        count > 30
      ) {
        fail("BAD_REQUEST", "Enter the number of carpets collected");
      }
      const photos = await ctx.db
        .query("carpetDeliveryProofs")
        .withIndex("by_stopId", (q) => q.eq("stopId", stop._id))
        .take(1);
      if (photos.length === 0) {
        fail("BAD_REQUEST", "Upload at least one pickup proof photo");
      }
      if (count !== stop.expectedCarpetCount && !note) {
        fail(
          "BAD_REQUEST",
          "Add a note when the collected carpet count differs",
        );
      }
      const token = newQuoteToken();
      const expiresAt = Date.now() + LINK_LIFETIME_MS;
      const tokenHash = await hashQuoteToken(token);
      await ctx.db.patch("carpetDeliveryStops", stop._id, {
        status: "driver_completed",
        actualCarpetCount: count,
        driverNote: note,
        driverCompletedAt: new Date().toISOString(),
        driverCompletedByEmployeeId: staff.employee._id,
        driverCompletedByName: staff.employee.fullName,
        customerTokenHash: tokenHash,
        customerTokenExpiresAt: expiresAt,
      });
      await queueStopNotification(ctx, stop, order, token, tokenHash);
      await updateRunStatus(ctx, run._id);
      return { status: "driver_completed" as const, token, expiresAt };
    }

    const carpets = await ctx.db
      .query("carpets")
      .withIndex("by_orderId", (q) => q.eq("orderId", stop.orderId))
      .take(30);
    if (
      !order ||
      carpets.length !== order.carpetCount ||
      carpets.some((carpet) => carpet.stageKey !== "ready")
    ) {
      fail(
        "BAD_REQUEST",
        "All expected carpets must still be Ready before delivery",
      );
    }

    const token = newQuoteToken();
    const expiresAt = Date.now() + LINK_LIFETIME_MS;
    const tokenHash = await hashQuoteToken(token);
    await ctx.db.patch("carpetDeliveryStops", stop._id, {
      status: "driver_completed",
      driverNote: note,
      driverCompletedAt: new Date().toISOString(),
      driverCompletedByEmployeeId: staff.employee._id,
      driverCompletedByName: staff.employee.fullName,
      customerTokenHash: tokenHash,
      customerTokenExpiresAt: expiresAt,
    });
    await queueStopNotification(ctx, stop, order, token, tokenHash);
    await updateRunStatus(ctx, run._id);
    return { status: "driver_completed" as const, token, expiresAt };
  },
});

export const issueConfirmationLink = mutation({
  args: { stopId: v.id("carpetDeliveryStops") },
  handler: async (ctx, args) => {
    const staff = await requireStaff(ctx);
    const stop = await ctx.db.get("carpetDeliveryStops", args.stopId);
    if (!stop) fail("NOT_FOUND", "Delivery stop not found");
    branchScope(staff, stop.branchId);
    const run = await ctx.db.get("carpetDeliveryRuns", stop.runId);
    const isDispatcher = staff.permissions.includes("carpets.dispatch");
    const isAssignedDriver =
      staff.permissions.includes("carpets.drive") &&
      run?.driverEmployeeId === staff.employee._id;
    if (!isDispatcher && !isAssignedDriver) {
      fail("FORBIDDEN", "Your role does not allow this");
    }
    if (stop.status !== "driver_completed") {
      fail(
        "CONFLICT",
        "Customer confirmation is available after the driver completes this stop",
      );
    }
    const token = newQuoteToken();
    const expiresAt = Date.now() + LINK_LIFETIME_MS;
    const tokenHash = await hashQuoteToken(token);
    await ctx.db.patch("carpetDeliveryStops", stop._id, {
      customerTokenHash: tokenHash,
      customerTokenExpiresAt: expiresAt,
    });
    const order = await ctx.db.get("carpetOrders", stop.orderId);
    if (!order) fail("NOT_FOUND", "Carpet order not found");
    await queueStopNotification(ctx, stop, order, token, tokenHash);
    return { token, expiresAt };
  },
});

export const publicConfirmation = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    if (!TOKEN_PATTERN.test(args.token)) return null;
    const tokenHash = await hashQuoteToken(args.token);
    const stop = await ctx.db
      .query("carpetDeliveryStops")
      .withIndex("by_customerTokenHash", (q) =>
        q.eq("customerTokenHash", tokenHash),
      )
      .unique();
    if (
      !stop ||
      stop.customerTokenHash !== tokenHash ||
      !stop.customerTokenExpiresAt ||
      stop.customerTokenExpiresAt <= Date.now()
    ) {
      return null;
    }
    const [order, run] = await Promise.all([
      ctx.db.get("carpetOrders", stop.orderId),
      ctx.db.get("carpetDeliveryRuns", stop.runId),
    ]);
    if (!order || !run) return null;
    return {
      orderNumber: order.number,
      customerName: order.customerName,
      kind: stop.kind,
      location: stop.location,
      carpetCount:
        stop.kind === "pickup"
          ? (stop.actualCarpetCount ?? stop.expectedCarpetCount)
          : stop.expectedCarpetCount,
      serviceDate: run.serviceDate,
      status: stop.status,
      customerNameRecorded: stop.customerName,
      customerRespondedAt: stop.customerRespondedAt,
      customerNote: stop.customerNote,
      driverName: stop.driverCompletedByName,
    };
  },
});

export const confirmPublic = mutation({
  args: {
    token: v.string(),
    decision: v.union(v.literal("confirmed"), v.literal("issue")),
    customerName: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (!TOKEN_PATTERN.test(args.token)) {
      fail("NOT_FOUND", "This delivery link is invalid or expired");
    }
    const tokenHash = await hashQuoteToken(args.token);
    const stop = await ctx.db
      .query("carpetDeliveryStops")
      .withIndex("by_customerTokenHash", (q) =>
        q.eq("customerTokenHash", tokenHash),
      )
      .unique();
    if (
      !stop ||
      stop.customerTokenHash !== tokenHash ||
      !stop.customerTokenExpiresAt ||
      stop.customerTokenExpiresAt <= Date.now() ||
      stop.status !== "driver_completed"
    ) {
      fail(
        "NOT_FOUND",
        "This confirmation link is invalid, expired or already used",
      );
    }
    const customerName = requireText(args.customerName, "Your name", 120);
    const note = optionalText(args.note, "Note", 500);
    if (args.decision === "issue" && !note) {
      fail("BAD_REQUEST", "Describe the delivery issue");
    }
    const customerRespondedAt = new Date().toISOString();
    await ctx.db.patch("carpetDeliveryStops", stop._id, {
      status:
        args.decision === "confirmed" ? "customer_confirmed" : "customer_issue",
      customerName,
      customerNote: note,
      customerRespondedAt,
    });
    const run = await ctx.db.get("carpetDeliveryRuns", stop.runId);
    if (run) await updateRunStatus(ctx, run._id);
    return { decision: args.decision, customerRespondedAt };
  },
});

export const overrideConfirmation = mutation({
  args: {
    stopId: v.id("carpetDeliveryStops"),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.deliveryOverride");
    const stop = await ctx.db.get("carpetDeliveryStops", args.stopId);
    if (!stop) fail("NOT_FOUND", "Delivery stop not found");
    branchScope(staff, stop.branchId);
    if (
      stop.status !== "driver_completed" &&
      stop.status !== "customer_issue"
    ) {
      fail(
        "CONFLICT",
        "Only an unconfirmed driver-completed stop can be overridden",
      );
    }
    const reason = requireText(args.reason, "Override reason", 500);
    const managerOverrideAt = new Date().toISOString();
    await ctx.db.patch("carpetDeliveryStops", stop._id, {
      status: "manager_overridden",
      managerOverrideAt,
      managerOverrideByName: staff.employee.fullName,
      managerOverrideReason: reason,
      customerTokenHash: undefined,
      customerTokenExpiresAt: undefined,
    });
    const run = await ctx.db.get("carpetDeliveryRuns", stop.runId);
    if (run) await updateRunStatus(ctx, run._id);
    await logAudit(ctx, staff, {
      action: "carpetDelivery.customerConfirmationOverridden",
      entityType: "carpetDelivery",
      entityId: stop._id,
      summary: `Manager override for ${stop.kind} customer confirmation: ${reason}`,
      branchId: stop.branchId,
    });
    return { status: "manager_overridden" as const, managerOverrideAt };
  },
});

export const expireUploadTicket = internalMutation({
  args: { uploadTicketId: v.id("carpetDeliveryUploads") },
  handler: async (ctx, args) => {
    const ticket = await ctx.db.get(
      "carpetDeliveryUploads",
      args.uploadTicketId,
    );
    if (!ticket || ticket.expiresAt > Date.now()) return;
    const storageId = ticket.storageId;
    if (storageId) {
      const proof = await ctx.db
        .query("carpetDeliveryProofs")
        .withIndex("by_storageId", (q) => q.eq("storageId", storageId))
        .first();
      if (!proof) await ctx.storage.delete(storageId);
    }
    await ctx.db.delete("carpetDeliveryUploads", ticket._id);
  },
});
