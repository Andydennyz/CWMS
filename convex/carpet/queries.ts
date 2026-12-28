import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { query } from "../_generated/server";
import { branchScope, requirePermission } from "../lib/access";
import { DEFAULT_CARPET_STAGES } from "../shared/carpetWorkflow";

export const list = query({
  args: {
    paginationOpts: paginationOptsValidator,
    branchId: v.optional(v.id("branches")),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.view");
    const branchId = branchScope(staff, args.branchId);
    const source = branchId
      ? ctx.db
          .query("carpetOrders")
          .withIndex("by_branchId", (q) => q.eq("branchId", branchId))
      : staff.employee.workspaceId
        ? ctx.db
            .query("carpetOrders")
            .withIndex("by_workspaceId", (q) =>
              q.eq("workspaceId", staff.employee.workspaceId),
            )
        : ctx.db.query("carpetOrders");
    const page = await source.order("desc").paginate(args.paginationOpts);
    return {
      ...page,
      page: await Promise.all(
        page.page.map(async (order) => {
          const [carpets, workflow] = await Promise.all([
            ctx.db
              .query("carpets")
              .withIndex("by_orderId", (q) => q.eq("orderId", order._id))
              .take(30),
            ctx.db
              .query("carpetWorkflowSettings")
              .withIndex("by_branchId", (q) => q.eq("branchId", order.branchId))
              .unique(),
          ]);
          const stages = workflow?.stages ?? DEFAULT_CARPET_STAGES;
          const stageCounts = new Map<string, number>();
          for (const carpet of carpets) {
            const key = carpet.stageKey ?? DEFAULT_CARPET_STAGES[0].key;
            const name =
              stages.find((stage) => stage.key === key)?.name ??
              carpet.stageName ??
              "Received";
            stageCounts.set(name, (stageCounts.get(name) ?? 0) + 1);
          }
          return {
            ...order,
            stageSummary: [...stageCounts].map(([name, count]) => ({
              name,
              count,
            })),
          };
        }),
      ),
    };
  },
});

export const get = query({
  args: { orderId: v.id("carpetOrders") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.view");
    const order = await ctx.db.get("carpetOrders", args.orderId);
    if (!order) return null;
    branchScope(staff, order.branchId);
    const carpets = await ctx.db
      .query("carpets")
      .withIndex("by_orderId", (q) => q.eq("orderId", order._id))
      .take(30);
    return { order, carpets };
  },
});

export const find = query({
  args: { term: v.string() },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "carpets.view");
    const term = args.term.trim().toUpperCase();
    if (term.length < 4 || term.length > 30) return null;
    const carpetTag = /^CAR-?\d+$/i.test(term)
      ? `CAR-${term.replace(/^CAR-?/i, "").padStart(5, "0")}`
      : null;
    const orderNumber = /^CPO-?\d+$/i.test(term)
      ? `CPO-${term.replace(/^CPO-?/i, "").padStart(5, "0")}`
      : null;
    let order = orderNumber
      ? staff.employee.workspaceId
        ? await ctx.db
            .query("carpetOrders")
            .withIndex("by_workspaceId_and_number", (q) =>
              q
                .eq("workspaceId", staff.employee.workspaceId)
                .eq("number", orderNumber),
            )
            .first()
        : await ctx.db
            .query("carpetOrders")
            .withIndex("by_number", (q) => q.eq("number", orderNumber))
            .first()
      : null;
    if (!order && carpetTag) {
      const carpet = staff.employee.workspaceId
        ? await ctx.db
            .query("carpets")
            .withIndex("by_workspaceId_and_trackingNumber", (q) =>
              q
                .eq("workspaceId", staff.employee.workspaceId)
                .eq("trackingNumber", carpetTag),
            )
            .first()
        : await ctx.db
            .query("carpets")
            .withIndex("by_trackingNumber", (q) =>
              q.eq("trackingNumber", carpetTag),
            )
            .first();
      order = carpet ? await ctx.db.get("carpetOrders", carpet.orderId) : null;
    }
    if (!order) return null;
    branchScope(staff, order.branchId);
    const carpets = await ctx.db
      .query("carpets")
      .withIndex("by_orderId", (q) => q.eq("orderId", order._id))
      .take(30);
    return { order, carpets };
  },
});
