import type { Infer } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { auditChange } from "../schema/audit";
import type { Staff } from "./access";

type Change = Infer<typeof auditChange>;

type AuditEntry = {
  action: string;
  entityType:
    | "customer"
    | "employee"
    | "role"
    | "branch"
    | "business"
    | "vehicle"
    | "washJob"
    | "washService"
    | "washBay"
    | "washSettings"
    | "carpetOrder"
    | "carpetDelivery"
    | "carpetPricing"
    | "billingInvoice"
    | "billingPayment"
    | "cashierShift"
    | "billingCatalog"
    | "inventoryProduct"
    | "inventorySupplier"
    | "inventoryPurchaseOrder"
    | "inventoryConsumptionRule"
    | "financeBill"
    | "financeBillPayment"
    | "financeReconciliation";
  entityId: string;
  summary: string;
  changes?: Change[];
  branchId?: Id<"branches">;
};

export async function logAudit(
  ctx: MutationCtx,
  staff: Staff,
  entry: AuditEntry,
) {
  await ctx.db.insert("auditLogs", {
    ...entry,
    workspaceId: staff.employee.workspaceId,
    actorUserId: staff.user._id,
    actorName: staff.employee.fullName,
    at: new Date().toISOString(),
  });
}

function display(value: unknown): string | undefined {
  if (value === undefined || value === "") return undefined;
  return Array.isArray(value) ? value.join(", ") : String(value);
}

/** Lists only the fields whose value actually differs. */
export function diffFields<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
  labels: Partial<Record<keyof T & string, string>>,
): Change[] {
  return Object.entries(labels).flatMap(([field, label]) => {
    const previous = display(before[field]);
    const next = display(after[field]);
    return previous === next
      ? []
      : [{ field: String(label), before: previous, after: next }];
  });
}
