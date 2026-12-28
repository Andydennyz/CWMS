import { paginationOptsValidator } from "convex/server";
import { query } from "../_generated/server";
import { branchScope, requirePermission } from "../lib/access";

export const list = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "audit.view");
    const branchId = branchScope(staff);
    const rows = branchId
      ? ctx.db.query("auditLogs").withIndex("by_branchId", (q) => q.eq("branchId", branchId))
      : staff.employee.workspaceId
        ? ctx.db
            .query("auditLogs")
            .withIndex("by_workspaceId", (q) =>
              q.eq("workspaceId", staff.employee.workspaceId),
            )
        : ctx.db.query("auditLogs");
    return await rows.order("desc").paginate(args.paginationOpts);
  },
});
