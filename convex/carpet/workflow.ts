import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { branchScope, requirePermission } from "../lib/access";
import { fail, optionalText, requireText } from "../lib/errors";
import { consumeCarpetStage } from "../lib/inventory";
import { queueCustomerNotification } from "../lib/notifications";
import { carpetQualityChecklist } from "../schema/carpetWorkflow";
import {
  CARPET_QUALITY_CHECKS,
  DEFAULT_CARPET_STAGES,
} from "../shared/carpetWorkflow";

const stageValidator = v.object({ key: v.string(), name: v.string() });

function stagesFor(
  configured: Array<{ key: string; name: string }> | undefined,
) {
  return configured?.length ? configured : [...DEFAULT_CARPET_STAGES];
}

export const configuration = query({
  args: { branchId: v.id("branches") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.view");
    branchScope(staff, args.branchId);
    const settings = await ctx.db
      .query("carpetWorkflowSettings")
      .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
      .unique();
    return { branchId: args.branchId, stages: stagesFor(settings?.stages) };
  },
});

export const saveStages = mutation({
  args: {
    branchId: v.id("branches"),
    stages: v.array(stageValidator),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.configure");
    branchScope(staff, args.branchId);
    if (args.stages.length < 3 || args.stages.length > 12) {
      fail("BAD_REQUEST", "Workflow must have between 3 and 12 stages");
    }
    if (
      args.stages[0].key !== "received" ||
      args.stages[args.stages.length - 1].key !== "ready" ||
      args.stages[args.stages.length - 2].key !== "quality_check"
    ) {
      fail(
        "BAD_REQUEST",
        "Received must be first, Quality Check before Ready, and Ready last",
      );
    }
    const keys = new Set<string>();
    const names = new Set<string>();
    const stages = args.stages.map((stage) => {
      if (!/^[a-z0-9_-]{2,40}$/i.test(stage.key)) {
        fail("BAD_REQUEST", "Stage keys must be 2–40 letters, numbers, _ or -");
      }
      const key = stage.key.toLowerCase();
      const name = requireText(stage.name, "Stage name", 40);
      if (keys.has(key) || names.has(name.toLocaleLowerCase())) {
        fail("BAD_REQUEST", "Stage keys and names must be unique");
      }
      keys.add(key);
      names.add(name.toLocaleLowerCase());
      return { key, name };
    });

    const existing = await ctx.db
      .query("carpetWorkflowSettings")
      .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
      .unique();
    const oldStages = stagesFor(existing?.stages);
    for (const stage of oldStages) {
      if (keys.has(stage.key)) continue;
      const inUse = await ctx.db
        .query("carpets")
        .withIndex("by_branchId_and_stageKey", (q) =>
          q.eq("branchId", args.branchId).eq("stageKey", stage.key),
        )
        .first();
      if (inUse) {
        fail(
          "CONFLICT",
          `Move carpets out of ${stage.name} before removing that stage`,
        );
      }
    }

    if (existing) {
      await ctx.db.patch("carpetWorkflowSettings", existing._id, { stages });
    } else {
      await ctx.db.insert("carpetWorkflowSettings", {
        branchId: args.branchId,
        stages,
      });
    }
    return stages;
  },
});

export const list = query({
  args: {
    branchId: v.id("branches"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.view");
    branchScope(staff, args.branchId);
    const page = await ctx.db
      .query("carpets")
      .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
      .order("desc")
      .paginate(args.paginationOpts);
    return {
      ...page,
      page: await Promise.all(
        page.page.map(async (carpet) => ({
          ...carpet,
          order: await ctx.db.get("carpetOrders", carpet.orderId),
        })),
      ),
    };
  },
});

export const move = mutation({
  args: {
    carpetId: v.id("carpets"),
    expectedStageKey: v.optional(v.string()),
    toStageKey: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.process");
    const carpet = await ctx.db.get("carpets", args.carpetId);
    if (!carpet) fail("NOT_FOUND", "Carpet not found");
    branchScope(staff, carpet.branchId);
    const settings = await ctx.db
      .query("carpetWorkflowSettings")
      .withIndex("by_branchId", (q) => q.eq("branchId", carpet.branchId))
      .unique();
    const stages = stagesFor(settings?.stages);
    const currentKey = carpet.stageKey ?? DEFAULT_CARPET_STAGES[0].key;
    const current = stages.find((stage) => stage.key === currentKey);
    const next = stages.find((stage) => stage.key === args.toStageKey);
    if (!current || !next) fail("BAD_REQUEST", "Choose a configured stage");
    if (
      args.expectedStageKey !== undefined &&
      args.expectedStageKey !== currentKey
    ) {
      fail("CONFLICT", "This carpet's stage changed. Refresh and try again.");
    }
    if (current.key === next.key) {
      fail("BAD_REQUEST", "Choose a different stage");
    }
    if (next.key === "ready") {
      fail(
        "BAD_REQUEST",
        "A carpet can be marked Ready only after it passes QC",
      );
    }
    const note = optionalText(args.note, "Stage note", 500);
    const changedAt = new Date().toISOString();
    await consumeCarpetStage(ctx, staff, carpet, next.key);
    await ctx.db.patch("carpets", carpet._id, {
      stageKey: next.key,
      stageName: next.name,
    });
    const historyId = await ctx.db.insert("carpetStageHistory", {
      carpetId: carpet._id,
      orderId: carpet.orderId,
      branchId: carpet.branchId,
      fromStageKey: current.key,
      fromStageName: current.name,
      toStageKey: next.key,
      toStageName: next.name,
      note,
      changedAt,
      changedByUserId: staff.user._id,
      changedByEmployeeId: staff.employee._id,
      changedByName: staff.employee.fullName,
    });
    const order = await ctx.db.get("carpetOrders", carpet.orderId);
    if (order) {
      await queueCustomerNotification(ctx, {
        branchId: carpet.branchId,
        customerId: order.customerId,
        eventKey: "carpet_stage",
        sourceId: historyId,
        idempotencyKey: `carpet_stage:${historyId}`,
        variables: {
          customerName: order.customerName,
          orderNumber: order.number,
          stageName: next.name,
        },
      });
    }
    return { stageKey: next.key, stageName: next.name };
  },
});

export const inspect = mutation({
  args: {
    carpetId: v.id("carpets"),
    checklist: carpetQualityChecklist,
    note: v.optional(v.string()),
    returnToStageKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.inspect");
    const carpet = await ctx.db.get("carpets", args.carpetId);
    if (!carpet) fail("NOT_FOUND", "Carpet not found");
    branchScope(staff, carpet.branchId);
    const settings = await ctx.db
      .query("carpetWorkflowSettings")
      .withIndex("by_branchId", (q) => q.eq("branchId", carpet.branchId))
      .unique();
    const stages = stagesFor(settings?.stages);
    const currentKey = carpet.stageKey ?? DEFAULT_CARPET_STAGES[0].key;
    const currentIndex = stages.findIndex((stage) => stage.key === currentKey);
    if (currentIndex < 0 || currentKey !== "quality_check") {
      fail("BAD_REQUEST", "Move the carpet to Quality Check before inspecting");
    }

    const failedChecks = CARPET_QUALITY_CHECKS.filter(
      ({ key }) => args.checklist[key] === "fail",
    );
    const note = optionalText(args.note, "Inspection note", 1000);
    const isFailure = failedChecks.length > 0;
    let destination: { key: string; name: string };
    if (isFailure) {
      if (!args.returnToStageKey) {
        fail("BAD_REQUEST", "Choose a stage to return the failed carpet to");
      }
      const returnStage = stages.find(
        (stage) => stage.key === args.returnToStageKey,
      );
      if (!returnStage) {
        fail("BAD_REQUEST", "Choose a configured return stage");
      }
      destination = returnStage;
      const destinationIndex = stages.findIndex(
        (stage) => stage.key === args.returnToStageKey,
      );
      if (!destination || destinationIndex >= currentIndex) {
        fail(
          "BAD_REQUEST",
          "Failed carpets must return to a stage before Quality Check",
        );
      }
      if (!note) {
        fail("BAD_REQUEST", "Add a note describing the failed quality checks");
      }
    } else {
      destination = stages[stages.length - 1];
    }

    const inspectedAt = new Date().toISOString();
    await ctx.db.insert("carpetInspections", {
      carpetId: carpet._id,
      orderId: carpet.orderId,
      branchId: carpet.branchId,
      checklist: args.checklist,
      result: isFailure ? "failed" : "passed",
      note,
      returnedToStageKey: isFailure ? destination.key : undefined,
      returnedToStageName: isFailure ? destination.name : undefined,
      inspectedAt,
      inspectedByUserId: staff.user._id,
      inspectedByEmployeeId: staff.employee._id,
      inspectedByName: staff.employee.fullName,
    });
    await ctx.db.patch("carpets", carpet._id, {
      stageKey: destination.key,
      stageName: destination.name,
    });
    const historyId = await ctx.db.insert("carpetStageHistory", {
      carpetId: carpet._id,
      orderId: carpet.orderId,
      branchId: carpet.branchId,
      fromStageKey: currentKey,
      fromStageName:
        stages[currentIndex]?.name ?? carpet.stageName ?? "Quality Check",
      toStageKey: destination.key,
      toStageName: destination.name,
      note: isFailure
        ? `Quality failed. Returned for rework. ${note}`
        : "Quality checks passed",
      changedAt: inspectedAt,
      changedByUserId: staff.user._id,
      changedByEmployeeId: staff.employee._id,
      changedByName: staff.employee.fullName,
    });
    const order = await ctx.db.get("carpetOrders", carpet.orderId);
    if (order) {
      await queueCustomerNotification(ctx, {
        branchId: carpet.branchId,
        customerId: order.customerId,
        eventKey: "carpet_stage",
        sourceId: historyId,
        idempotencyKey: `carpet_stage:${historyId}`,
        variables: {
          customerName: order.customerName,
          orderNumber: order.number,
          stageName: destination.name,
        },
      });
    }
    return { result: isFailure ? "failed" : "passed", ...destination };
  },
});

export const history = query({
  args: { carpetId: v.id("carpets") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.view");
    const carpet = await ctx.db.get("carpets", args.carpetId);
    if (!carpet) return null;
    branchScope(staff, carpet.branchId);
    const [stageHistory, inspections, photos] = await Promise.all([
      ctx.db
        .query("carpetStageHistory")
        .withIndex("by_carpetId", (q) => q.eq("carpetId", carpet._id))
        .order("desc")
        .take(100),
      ctx.db
        .query("carpetInspections")
        .withIndex("by_carpetId", (q) => q.eq("carpetId", carpet._id))
        .order("desc")
        .take(50),
      ctx.db
        .query("carpetPhotos")
        .withIndex("by_carpetId", (q) => q.eq("carpetId", carpet._id))
        .order("desc")
        .take(30),
    ]);
    return {
      stageHistory,
      inspections,
      photos: photos.map(
        ({
          _id,
          _creationTime,
          kind,
          caption,
          sizeBytes,
          uploadedAt,
          uploadedByName,
        }) => ({
          _id,
          _creationTime,
          kind,
          caption,
          sizeBytes,
          uploadedAt,
          uploadedByName,
        }),
      ),
    };
  },
});
