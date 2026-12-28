import { v, type Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, type MutationCtx } from "../_generated/server";
import { requirePermission, requireStaff, type Staff } from "../lib/access";
import { logAudit } from "../lib/audit";
import {
  buildItems,
  claimBay,
  freeBay,
  logJob,
  moneyText,
  requireAttendant,
  requireOpenJob,
  saveJob,
  washSettings,
} from "../lib/carWash";
import { nextNumber, recordDay } from "../lib/counters";
import { assertBranch, registerCustomer } from "../lib/customers";
import { fail, optionalText, requireText } from "../lib/errors";
import { consumeWashJobStart } from "../lib/inventory";
import { queueCustomerNotification } from "../lib/notifications";
import {
  commissionFor,
  stageIndex,
  stageLabel,
  type Stage,
} from "../shared/carWash";
import { businessDay } from "../shared/time";
import { cleanVehicle, vehicleFields } from "./vehicles";

const customerChoice = v.union(
  v.object({ kind: v.literal("existing"), customerId: v.id("customers") }),
  v.object({ kind: v.literal("new"), fullName: v.string(), phone: v.string() }),
);

async function resolveCustomer(
  ctx: MutationCtx,
  staff: Staff,
  choice: Infer<typeof customerChoice>,
  branchId: Id<"branches">,
): Promise<Doc<"customers">> {
  let customerId: Id<"customers">;
  if (choice.kind === "existing") {
    customerId = choice.customerId;
  } else {
    if (!staff.permissions.includes("customers.manage")) {
      fail("FORBIDDEN", "Your role cannot register new customers");
    }
    customerId = await registerCustomer(ctx, staff, {
      fullName: choice.fullName,
      phone: choice.phone,
      category: "walk_in",
      preferredChannel: "sms",
      status: "active",
      branchId,
    });
  }
  const customer = await ctx.db.get("customers", customerId);
  if (!customer) fail("NOT_FOUND", "Customer not found");
  if (
    staff.employee.workspaceId &&
    customer.workspaceId !== staff.employee.workspaceId
  ) {
    fail("NOT_FOUND", "Customer not found");
  }
  if (customer.status === "blocked")
    fail("FORBIDDEN", `${customer.fullName} is blocked`);
  return customer;
}

/** Finds the vehicle by plate, updating or creating it, and refuses a second open job. */
async function resolveVehicle(
  ctx: MutationCtx,
  staff: Staff,
  input: Infer<typeof vehicleFields>,
  customer: Doc<"customers">,
  branchId: Id<"branches">,
) {
  const fields = await cleanVehicle(ctx, input, staff.employee.workspaceId);
  const existing = staff.employee.workspaceId
    ? await ctx.db
        .query("vehicles")
        .withIndex("by_workspaceId_and_plateNormalized", (q) =>
          q
            .eq("workspaceId", staff.employee.workspaceId)
            .eq("plateNormalized", fields.plateNormalized),
        )
        .first()
    : await ctx.db
        .query("vehicles")
        .withIndex("by_plateNormalized", (q) =>
          q.eq("plateNormalized", fields.plateNormalized),
        )
        .first();
  if (!existing) {
    const vehicleId = await ctx.db.insert("vehicles", {
      ...fields,
      workspaceId: staff.employee.workspaceId,
      customerId: customer._id,
    });
    return { vehicleId, fields };
  }
  const open = await ctx.db
    .query("washJobs")
    .withIndex("by_vehicleId_and_status", (q) =>
      q.eq("vehicleId", existing._id).eq("status", "open"),
    )
    .first();
  if (
    staff.employee.workspaceId &&
    existing.workspaceId !== staff.employee.workspaceId
  ) {
    fail("NOT_FOUND", "Vehicle not found");
  }
  if (open)
    fail(
      "CONFLICT",
      `${existing.plate} is already in the queue as ${open.number}`,
    );
  if (existing.customerId !== customer._id) {
    await logAudit(ctx, staff, {
      action: "vehicle.transferred",
      entityType: "vehicle",
      entityId: existing._id,
      summary: `Moved ${existing.plate} to ${customer.fullName}`,
      branchId,
    });
  }
  await ctx.db.patch("vehicles", existing._id, {
    ...fields,
    workspaceId: staff.employee.workspaceId,
    customerId: customer._id,
  });
  return { vehicleId: existing._id, fields };
}

function cleanDiscount(
  staff: Staff,
  discountCents: number,
  reason: string | undefined,
  subtotalCents: number,
) {
  if (discountCents === 0)
    return { discountCents: 0, discountReason: undefined };
  if (!staff.permissions.includes("payments.credit")) {
    fail("FORBIDDEN", "Your role cannot give discounts");
  }
  if (
    !Number.isInteger(discountCents) ||
    discountCents < 0 ||
    discountCents > subtotalCents
  ) {
    fail("BAD_REQUEST", "The discount cannot exceed the price");
  }
  return {
    discountCents,
    discountReason: requireText(reason ?? "", "Discount reason", 200),
  };
}

const subtotalOf = (items: Doc<"washJobs">["items"]) =>
  items.reduce((sum, item) => sum + item.priceCents, 0);

export const checkIn = mutation({
  args: {
    branchId: v.id("branches"),
    customer: customerChoice,
    vehicle: vehicleFields,
    serviceIds: v.array(v.id("washServices")),
    discountCents: v.number(),
    discountReason: v.optional(v.string()),
    attendantId: v.optional(v.id("employees")),
    bayId: v.optional(v.id("washBays")),
    condition: v.optional(v.string()),
    instructions: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"washJobs">> => {
    const staff = await requirePermission(ctx, "washes.operate");
    await assertBranch(ctx, staff, args.branchId);
    const customer = await resolveCustomer(
      ctx,
      staff,
      args.customer,
      args.branchId,
    );
    const { vehicleId, fields } = await resolveVehicle(
      ctx,
      staff,
      args.vehicle,
      customer,
      args.branchId,
    );

    const items = await buildItems(
      ctx,
      args.serviceIds,
      fields.size,
      [],
      staff.employee.workspaceId,
    );
    const subtotalCents = subtotalOf(items);
    const discount = cleanDiscount(
      staff,
      args.discountCents,
      args.discountReason,
      subtotalCents,
    );
    const totalCents = subtotalCents - discount.discountCents;
    const attendant = args.attendantId
      ? await requireAttendant(ctx, args.attendantId, args.branchId)
      : undefined;
    const { stages } = await washSettings(ctx, staff.employee.workspaceId);
    const assigned = stages.find((s) => s.key === "assigned" && s.enabled);

    const number = await nextNumber(ctx, "WSH", staff.employee.workspaceId);
    const arrivedAt = new Date().toISOString();
    const jobId = await ctx.db.insert("washJobs", {
      workspaceId: staff.employee.workspaceId,
      number,
      branchId: args.branchId,
      customerId: customer._id,
      vehicleId,
      customerName: customer.fullName,
      customerPhone: customer.phone,
      plate: fields.plate,
      vehicleLabel: [fields.color, fields.make, fields.model]
        .filter(Boolean)
        .join(" "),
      size: fields.size,
      items,
      subtotalCents,
      ...discount,
      totalCents,
      paidCents: 0,
      paymentStatus: totalCents === 0 ? "paid" : "unpaid",
      owing: false,
      status: "open",
      stage: attendant && assigned ? assigned.key : "checked_in",
      attendantId: attendant?._id,
      attendantName: attendant?.fullName,
      condition: optionalText(args.condition, "Vehicle condition", 1000),
      instructions: optionalText(args.instructions, "Instructions", 1000),
      arrivedAt,
    });
    if (args.bayId) {
      const bay = await claimBay(ctx, args.bayId, {
        _id: jobId,
        branchId: args.branchId,
      });
      await ctx.db.patch("washJobs", jobId, {
        bayId: bay._id,
        bayName: bay.name,
      });
    }
    await recordDay(
      ctx,
      "washJobs",
      args.branchId,
      businessDay(new Date(arrivedAt)),
      1,
    );
    await logJob(
      ctx,
      staff,
      { _id: jobId, number, branchId: args.branchId },
      "checked_in",
      `Checked in ${fields.plate} for ${customer.fullName}`,
    );
    return jobId;
  },
});

/** `null` clears the assignment; leaving a field out keeps it. */
export const assign = mutation({
  args: {
    jobId: v.id("washJobs"),
    attendantId: v.optional(v.union(v.id("employees"), v.null())),
    bayId: v.optional(v.union(v.id("washBays"), v.null())),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "washes.operate");
    const job = await requireOpenJob(ctx, staff, args.jobId);
    // Bays are free and commission is settled once the work has passed.
    if (job.passedAt)
      fail("BAD_REQUEST", "This vehicle already passed inspection");
    const patch: Partial<Doc<"washJobs">> = {};
    const notes: string[] = [];

    if (
      args.attendantId !== undefined &&
      args.attendantId !== (job.attendantId ?? null)
    ) {
      const attendant = args.attendantId
        ? await requireAttendant(ctx, args.attendantId, job.branchId)
        : undefined;
      patch.attendantId = attendant?._id;
      patch.attendantName = attendant?.fullName;
      notes.push(
        attendant ? `attendant ${attendant.fullName}` : "attendant removed",
      );
      const { stages } = await washSettings(ctx, staff.employee.workspaceId);
      const assigned = stages.find((s) => s.key === "assigned" && s.enabled);
      if (
        attendant &&
        assigned &&
        stageIndex(stages, job.stage) < stageIndex(stages, "assigned")
      ) {
        patch.stage = "assigned";
      }
    }
    if (args.bayId !== undefined && args.bayId !== (job.bayId ?? null)) {
      await freeBay(ctx, job);
      const bay = args.bayId ? await claimBay(ctx, args.bayId, job) : undefined;
      patch.bayId = bay?._id;
      patch.bayName = bay?.name;
      notes.push(bay ? `bay ${bay.name}` : "bay released");
    }
    if (notes.length === 0) return null;
    await saveJob(ctx, job, patch);
    await logJob(ctx, staff, job, "assigned", `Set ${notes.join(", ")}`);
    return null;
  },
});

/** Work cannot start without someone doing it and, where bays exist, a place. */
async function assertReadyForStage(
  ctx: MutationCtx,
  job: Doc<"washJobs">,
  stages: Stage[],
  target: string,
) {
  const index = stageIndex(stages, target);
  const working = index >= stageIndex(stages, "washing");
  if ((target === "assigned" || working) && !job.attendantId) {
    fail("BAD_REQUEST", "Assign an attendant first");
  }
  if (working && !job.bayId) {
    const bays = await ctx.db
      .query("washBays")
      .withIndex("by_branchId", (q) => q.eq("branchId", job.branchId))
      .take(50);
    if (bays.length > 0) fail("BAD_REQUEST", "Assign a washing bay first");
  }
}

export const setStage = mutation({
  args: { jobId: v.id("washJobs"), stage: v.string() },
  handler: async (ctx, args) => {
    const staff = await requireStaff(ctx);
    const operator = staff.permissions.includes("washes.operate");
    const performer = staff.permissions.includes("washes.perform");
    if (!operator && !performer)
      fail("FORBIDDEN", "Your role does not allow this");
    const job = await requireOpenJob(ctx, staff, args.jobId);
    const { stages } = await washSettings(ctx, staff.employee.workspaceId);
    const target = stages.find((s) => s.key === args.stage && s.enabled);
    if (!target || target.key === "collected")
      fail("BAD_REQUEST", "That stage is not available");
    if (target.key === job.stage) return null;

    const inspection = stageIndex(stages, "inspection");
    const to = stageIndex(stages, target.key);
    const from = stageIndex(stages, job.stage);
    // Past inspection, only Ready and Completed exist; before it, nothing may skip over.
    if (job.passedAt) {
      if (to <= inspection)
        fail("BAD_REQUEST", "This vehicle already passed inspection");
    } else if (to > inspection) {
      fail("BAD_REQUEST", "Quality inspection must pass first");
    }
    if (!operator && (job.attendantId !== staff.employee._id || to < from)) {
      fail("FORBIDDEN", "You can only move your own jobs forward");
    }
    if (!job.passedAt) await assertReadyForStage(ctx, job, stages, target.key);

    const startsWork = !job.startedAt && to >= stageIndex(stages, "washing");
    if (startsWork) await consumeWashJobStart(ctx, staff, job);
    await saveJob(ctx, job, {
      stage: target.key,
      startedAt: startsWork ? new Date().toISOString() : job.startedAt,
    });
    await logJob(
      ctx,
      staff,
      job,
      "stage",
      `${stageLabel(stages, job.stage)} to ${target.label}`,
    );
    return null;
  },
});

export const inspect = mutation({
  args: {
    jobId: v.id("washJobs"),
    passed: v.boolean(),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "washes.inspect");
    const job = await requireOpenJob(ctx, staff, args.jobId);
    if (job.stage !== "inspection")
      fail("BAD_REQUEST", "Send the job to quality inspection first");
    const notes = optionalText(args.notes, "Notes", 1000);

    if (!args.passed) {
      const reason = requireText(args.notes ?? "", "What needs fixing", 1000);
      await saveJob(ctx, job, {
        stage: "washing",
        inspectedByName: staff.employee.fullName,
        inspectionNotes: reason,
      });
      await logJob(
        ctx,
        staff,
        job,
        "inspection_failed",
        `Failed inspection: ${reason}`,
      );
      return null;
    }
    await freeBay(ctx, job);
    await saveJob(ctx, job, {
      stage: "ready",
      passedAt: new Date().toISOString(),
      inspectedByName: staff.employee.fullName,
      inspectionNotes: notes,
      bayId: undefined,
    });
    await logJob(
      ctx,
      staff,
      job,
      "inspection_passed",
      "Passed quality inspection",
    );
    const branch = await ctx.db.get("branches", job.branchId);
    await queueCustomerNotification(ctx, {
      branchId: job.branchId,
      customerId: job.customerId,
      eventKey: "wash_ready",
      sourceId: job._id,
      idempotencyKey: `wash_ready:${job._id}`,
      variables: {
        customerName: job.customerName,
        jobNumber: job.number,
        branchName: branch?.name ?? "",
        branchPhone: branch?.phone ?? "",
      },
    });
    return null;
  },
});

export const updateServices = mutation({
  args: {
    jobId: v.id("washJobs"),
    serviceIds: v.array(v.id("washServices")),
    discountCents: v.number(),
    discountReason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "washes.operate");
    const job = await requireOpenJob(ctx, staff, args.jobId);
    if (job.startedAt)
      fail("BAD_REQUEST", "Services cannot change after washing has started");
    const items = await buildItems(
      ctx,
      args.serviceIds,
      job.size,
      job.items,
      staff.employee.workspaceId,
    );
    const subtotalCents = subtotalOf(items);
    // An unchanged discount does not need the discount permission again.
    const discount =
      args.discountCents === job.discountCents &&
      args.discountCents <= subtotalCents
        ? {
            discountCents: job.discountCents,
            discountReason: job.discountReason,
          }
        : cleanDiscount(
            staff,
            args.discountCents,
            args.discountReason,
            subtotalCents,
          );
    const totalCents = subtotalCents - discount.discountCents;
    if (totalCents < job.paidCents) {
      fail(
        "BAD_REQUEST",
        "The new total is below what was paid. Reverse a payment first",
      );
    }
    // Credit was authorised for the old amount; a bigger bill needs a new approval.
    const credit =
      totalCents > job.totalCents
        ? { creditReason: undefined, creditByName: undefined }
        : {};
    await saveJob(ctx, job, {
      items,
      subtotalCents,
      ...discount,
      totalCents,
      ...credit,
    });
    await logJob(
      ctx,
      staff,
      job,
      "services",
      `Services changed to ${items.map((i) => i.name).join(", ")}`,
    );
    return null;
  },
});

export const approveCredit = mutation({
  args: { jobId: v.id("washJobs"), reason: v.string() },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "payments.credit");
    const job = await requireOpenJob(ctx, staff, args.jobId);
    if (job.paidCents >= job.totalCents)
      fail("BAD_REQUEST", "This job is already paid");
    const reason = requireText(args.reason, "Reason", 300);
    await saveJob(ctx, job, {
      creditReason: reason,
      creditByName: staff.employee.fullName,
    });
    await logJob(
      ctx,
      staff,
      job,
      "credit",
      `Authorised credit of ${await moneyText(ctx, job.totalCents - job.paidCents, staff.employee.workspaceId)}: ${reason}`,
    );
    return null;
  },
});

async function recordWork(
  ctx: MutationCtx,
  job: Doc<"washJobs">,
  rating: number | undefined,
  day: string,
) {
  if (!job.attendantId) return;
  const attendantId = job.attendantId;
  const { commission } = await washSettings(ctx, job.workspaceId);
  const rate = await ctx.db
    .query("washCommissionRates")
    .withIndex("by_employeeId", (q) => q.eq("employeeId", attendantId))
    .unique();
  const minutes =
    job.startedAt && job.passedAt
      ? Math.round(
          (Date.parse(job.passedAt) - Date.parse(job.startedAt)) / 60_000,
        )
      : undefined;
  await ctx.db.insert("washWork", {
  workspaceId: job.workspaceId,
    employeeId: attendantId,
    employeeName: job.attendantName ?? "Unknown",
    jobId: job._id,
    branchId: job.branchId,
    day,
    commissionCents: commissionFor({
      items: job.items,
      totalCents: job.totalCents,
      scheme: commission,
      rate: rate ?? undefined,
    }),
    minutes,
    rating,
  });
}

/** Hands the vehicle back: inspection passed, and paid or authorised on credit. */
export const release = mutation({
  args: {
    jobId: v.id("washJobs"),
    collectedByName: v.string(),
    rating: v.optional(v.number()),
    ratingComment: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "payments.record");
    const job = await requireOpenJob(ctx, staff, args.jobId);
    if (!job.passedAt)
      fail("BAD_REQUEST", "Quality inspection must pass first");
    if (job.paidCents < job.totalCents && !job.creditReason) {
      fail(
        "BAD_REQUEST",
        "Take payment or get credit authorised before release",
      );
    }
    const { rating } = args;
    if (
      rating !== undefined &&
      (!Number.isInteger(rating) || rating < 1 || rating > 5)
    ) {
      fail("BAD_REQUEST", "Rating must be from 1 to 5");
    }
    const collectedByName = requireText(
      args.collectedByName,
      "Who collected the vehicle",
      100,
    );
    const collectedAt = new Date().toISOString();
    const day = businessDay(new Date(collectedAt));

    await freeBay(ctx, job);
    await saveJob(ctx, job, {
      status: "collected",
      stage: "collected",
      collectedAt,
      collectedByName,
      releasedByName: staff.employee.fullName,
      rating,
      ratingComment: optionalText(args.ratingComment, "Comment", 500),
      bayId: undefined,
    });
    await recordDay(ctx, "washCompleted", job.branchId, day, 1);
    await recordWork(ctx, job, rating, day);
    await logJob(ctx, staff, job, "released", `Released to ${collectedByName}`);
    return null;
  },
});

export const cancel = mutation({
  args: { jobId: v.id("washJobs"), reason: v.string() },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "washes.operate");
    const job = await requireOpenJob(ctx, staff, args.jobId);
    if (job.paidCents > 0)
      fail("BAD_REQUEST", "Reverse the payments before cancelling");
    const reason = requireText(args.reason, "Reason", 300);
    await freeBay(ctx, job);
    await saveJob(ctx, job, {
      status: "cancelled",
      cancelReason: reason,
      bayId: undefined,
    });
    await recordDay(
      ctx,
      "washJobs",
      job.branchId,
      businessDay(new Date(job.arrivedAt)),
      -1,
    );
    await logJob(ctx, staff, job, "cancelled", `Cancelled: ${reason}`);
    return null;
  },
});
