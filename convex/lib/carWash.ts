import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import {
  DEFAULT_COMMISSION,
  DEFAULT_SIZES,
  DEFAULT_STAGES,
  paymentStatusOf,
  priceFor,
} from "../shared/carWash";
import { formatMoney } from "../shared/money";
import { effectivePermissions } from "../shared/permissions";
import { branchScope, type Staff } from "./access";
import { logAudit } from "./audit";
import { bumpCounter, washOwingKey } from "./counters";
import { fail } from "./errors";

export async function washSettings(
  ctx: QueryCtx,
  workspaceId?: Id<"workspaces">,
) {
  const row = workspaceId
    ? await ctx.db
        .query("washSettings")
        .withIndex("by_workspaceId", (q) => q.eq("workspaceId", workspaceId))
        .first()
    : await ctx.db.query("washSettings").first();
  return {
    stages: row?.stages ?? DEFAULT_STAGES,
    sizes: row?.sizes ?? DEFAULT_SIZES,
    commission: row?.commission ?? DEFAULT_COMMISSION,
  };
}

export async function moneyText(
  ctx: QueryCtx,
  cents: number,
  workspaceId?: Id<"workspaces">,
) {
  const business = workspaceId
    ? await ctx.db
        .query("businessSettings")
        .withIndex("by_workspaceId", (q) => q.eq("workspaceId", workspaceId))
        .first()
    : await ctx.db.query("businessSettings").first();
  return formatMoney(cents, business?.currency ?? "KES");
}

/** Loads a job and checks the caller may work in its branch. */
export async function requireJob(ctx: QueryCtx, staff: Staff, jobId: Id<"washJobs">) {
  const job = await ctx.db.get("washJobs", jobId);
  if (!job) fail("NOT_FOUND", "Job not found");
  if (staff.employee.workspaceId && job.workspaceId !== staff.employee.workspaceId) {
    fail("NOT_FOUND", "Job not found");
  }
  branchScope(staff, job.branchId);
  return job;
}

export async function requireOpenJob(ctx: QueryCtx, staff: Staff, jobId: Id<"washJobs">) {
  const job = await requireJob(ctx, staff, jobId);
  if (job.status !== "open") fail("BAD_REQUEST", `This job is already ${job.status}`);
  return job;
}

const owedCents = (job: Pick<Doc<"washJobs">, "status" | "totalCents" | "paidCents">) =>
  job.status === "collected" ? Math.max(job.totalCents - job.paidCents, 0) : 0;

/**
 * The only way to change a job: it keeps the payment status and the
 * outstanding-balance totals in step with the money on the record.
 */
export async function saveJob(
  ctx: MutationCtx,
  job: Doc<"washJobs">,
  patch: Partial<Doc<"washJobs">>,
) {
  const next = { ...job, ...patch };
  await ctx.db.patch("washJobs", job._id, {
    ...patch,
    // `creditReason` present means a supervisor authorised release before payment.
    paymentStatus: paymentStatusOf(next.totalCents, next.paidCents, !!next.creditReason),
    owing: owedCents(next) > 0,
  });
  const delta = owedCents(next) - owedCents(job);
  if (delta !== 0) {
    const branch = await ctx.db.get("branches", job.branchId);
    for (const scope of ["all", job.branchId]) {
      await bumpCounter(ctx, washOwingKey(scope), delta, branch?.workspaceId);
    }
  }
}

export async function logJob(
  ctx: MutationCtx,
  staff: Staff,
  job: Pick<Doc<"washJobs">, "_id" | "number" | "branchId">,
  action: string,
  summary: string,
) {
  await logAudit(ctx, staff, {
    action: `washJob.${action}`,
    entityType: "washJob",
    entityId: job._id,
    summary: `${job.number}: ${summary}`,
    branchId: job.branchId,
  });
}

/** Prices come from the catalogue on the server, never from the caller. */
export async function buildItems(
  ctx: QueryCtx,
  serviceIds: Id<"washServices">[],
  size: string,
  keep: Doc<"washJobs">["items"] = [],
  workspaceId?: Id<"workspaces">,
): Promise<Doc<"washJobs">["items"]> {
  const unique = [...new Set(serviceIds)];
  if (unique.length === 0) fail("BAD_REQUEST", "Choose at least one service");
  if (unique.length > 30) fail("BAD_REQUEST", "Choose up to 30 services");
  return await Promise.all(
    unique.map(async (serviceId) => {
      // Services already on the job keep the price agreed at the time.
      const existing = keep.find((item) => item.serviceId === serviceId);
      if (existing) return existing;
      const service = await ctx.db.get("washServices", serviceId);
      if (
        !service?.active ||
        (workspaceId && service.workspaceId !== workspaceId)
      ) {
        fail("BAD_REQUEST", "One of the services is no longer offered");
      }
      const priceCents = priceFor(service, size);
      if (priceCents === undefined) {
        fail("BAD_REQUEST", `${service.name} has no price for this vehicle size`);
      }
      return {
        serviceId,
        name: service.name,
        kind: service.kind,
        priceCents,
        durationMinutes: service.durationMinutes,
        commissionType: service.commissionType,
        commissionValue: service.commissionValue,
      };
    }),
  );
}

export async function canPerform(ctx: QueryCtx, employee: Doc<"employees">) {
  const role = await ctx.db.get("roles", employee.roleId);
  return !!role && effectivePermissions(role).includes("washes.perform");
}

export async function requireAttendant(
  ctx: QueryCtx,
  employeeId: Id<"employees">,
  branchId: Id<"branches">,
) {
  const employee = await ctx.db.get("employees", employeeId);
  if (!employee || employee.status !== "active" || employee.branchId !== branchId) {
    fail("BAD_REQUEST", "Choose an active attendant from this branch");
  }
  if (!(await canPerform(ctx, employee))) {
    fail("BAD_REQUEST", `${employee.fullName}'s role cannot be assigned to washes`);
  }
  return employee;
}

/** Fails when another job holds the bay. Mutations are transactional, so two
 * people assigning the same bay at once cannot both succeed. */
export async function claimBay(
  ctx: MutationCtx,
  bayId: Id<"washBays">,
  job: Pick<Doc<"washJobs">, "_id" | "branchId">,
) {
  const bay = await ctx.db.get("washBays", bayId);
  if (!bay || bay.branchId !== job.branchId) fail("BAD_REQUEST", "Choose a bay in this branch");
  if (bay.maintenance) fail("CONFLICT", `${bay.name} is under maintenance`);
  if (bay.currentJobId && bay.currentJobId !== job._id) {
    fail("CONFLICT", `${bay.name} is already occupied`);
  }
  await ctx.db.patch("washBays", bayId, { currentJobId: job._id });
  return bay;
}

export async function freeBay(ctx: MutationCtx, job: Pick<Doc<"washJobs">, "_id" | "bayId">) {
  if (!job.bayId) return;
  const bay = await ctx.db.get("washBays", job.bayId);
  if (bay?.currentJobId === job._id) {
    await ctx.db.patch("washBays", bay._id, { currentJobId: undefined });
  }
}
