import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { Staff } from "./access";
import { fail } from "./errors";

type StockLine = { productId: Id<"inventoryProducts">; quantity: number };

function roundedQuantity(value: number) {
  return Math.round(value * 1000) / 1000;
}

export async function changeInventoryStock(
  ctx: MutationCtx,
  staff: Staff,
  product: Doc<"inventoryProducts">,
  quantityChange: number,
  type: "adjustment" | "purchase",
  reason: string,
  referenceType?: string,
  referenceId?: string,
) {
  const quantityAfter = roundedQuantity(product.onHand + quantityChange);
  if (quantityAfter < 0) {
    fail("BAD_REQUEST", `Stock adjustment would make ${product.name} negative`);
  }
  await ctx.db.patch("inventoryProducts", product._id, {
    onHand: quantityAfter,
  });
  await ctx.db.insert("inventoryMovements", {
    branchId: product.branchId,
    productId: product._id,
    productName: product.name,
    type,
    quantityChange,
    quantityAfter,
    reason,
    referenceType,
    referenceId,
    at: new Date().toISOString(),
    employeeId: staff.employee._id,
    employeeName: staff.employee.fullName,
  });
}

async function applyStockDeltas(
  ctx: MutationCtx,
  staff: Staff,
  branchId: Id<"branches">,
  sourceKey: string,
  sourceType: string,
  sourceId: string,
  type: "consumption" | "pos_sale",
  reason: string,
  lines: StockLine[],
) {
  const existing = await ctx.db
    .query("inventoryApplications")
    .withIndex("by_branchId_and_sourceKey", (q) =>
      q.eq("branchId", branchId).eq("sourceKey", sourceKey),
    )
    .unique();
  if (existing) return;

  const quantities = new Map<Id<"inventoryProducts">, number>();
  for (const line of lines) {
    quantities.set(
      line.productId,
      roundedQuantity((quantities.get(line.productId) ?? 0) + line.quantity),
    );
  }

  const products: Array<{
    product: Doc<"inventoryProducts">;
    quantity: number;
  }> = [];
  for (const [productId, quantity] of quantities) {
    if (!Number.isFinite(quantity) || quantity <= 0) {
      fail("BAD_REQUEST", "Inventory consumption quantity is invalid");
    }
    const product = await ctx.db.get("inventoryProducts", productId);
    if (!product || product.branchId !== branchId || !product.active) {
      fail(
        "BAD_REQUEST",
        "A stock item required for this transaction is unavailable",
      );
    }
    if (roundedQuantity(product.onHand - quantity) < 0) {
      fail(
        "BAD_REQUEST",
        `Insufficient stock for ${product.name}: ${product.onHand} ${product.unit} available`,
      );
    }
    products.push({ product, quantity });
  }

  for (const { product, quantity } of products) {
    const quantityAfter = roundedQuantity(product.onHand - quantity);
    await ctx.db.patch("inventoryProducts", product._id, {
      onHand: quantityAfter,
    });
    await ctx.db.insert("inventoryMovements", {
      branchId,
      productId: product._id,
      productName: product.name,
      type,
      quantityChange: -quantity,
      quantityAfter,
      reason,
      referenceType: sourceType,
      referenceId: sourceId,
      at: new Date().toISOString(),
      employeeId: staff.employee._id,
      employeeName: staff.employee.fullName,
    });
  }
  const at = new Date().toISOString();
  await ctx.db.insert("inventoryApplications", {
    branchId,
    sourceKey,
    appliedAt: at,
    appliedByEmployeeId: staff.employee._id,
    appliedByName: staff.employee.fullName,
  });
}

export async function consumeWashJobStart(
  ctx: MutationCtx,
  staff: Staff,
  job: Doc<"washJobs">,
) {
  const rules = await ctx.db
    .query("inventoryConsumptionRules")
    .withIndex("by_branchId_and_workflow", (q) =>
      q.eq("branchId", job.branchId).eq("workflow", "car_wash"),
    )
    .take(500);
  const serviceCounts = new Map<Id<"washServices">, number>();
  for (const item of job.items) {
    serviceCounts.set(
      item.serviceId,
      (serviceCounts.get(item.serviceId) ?? 0) + 1,
    );
  }
  const lines = rules.flatMap((rule) => {
    const count =
      rule.active && rule.washServiceId
        ? (serviceCounts.get(rule.washServiceId) ?? 0)
        : 0;
    return count > 0
      ? [{ productId: rule.productId, quantity: rule.quantity * count }]
      : [];
  });
  await applyStockDeltas(
    ctx,
    staff,
    job.branchId,
    `wash_job:${job._id}`,
    "wash_job",
    job._id,
    "consumption",
    `Consumption for wash job ${job.number}`,
    lines,
  );
}

export async function consumeCarpetStage(
  ctx: MutationCtx,
  staff: Staff,
  carpet: Doc<"carpets">,
  stageKey: string,
) {
  const rules = await ctx.db
    .query("inventoryConsumptionRules")
    .withIndex("by_branchId_and_workflow", (q) =>
      q.eq("branchId", carpet.branchId).eq("workflow", "carpet"),
    )
    .take(500);
  const lines = rules
    .filter((rule) => rule.active && rule.stageKey === stageKey)
    .map((rule) => ({ productId: rule.productId, quantity: rule.quantity }));
  if (lines.length === 0) return;
  await applyStockDeltas(
    ctx,
    staff,
    carpet.branchId,
    `carpet_stage:${carpet._id}:${stageKey}`,
    "carpet_stage",
    carpet._id,
    "consumption",
    `Consumption for carpet ${carpet.trackingNumber} at ${stageKey}`,
    lines,
  );
}

export async function consumeInvoiceProducts(
  ctx: MutationCtx,
  staff: Staff,
  branchId: Id<"branches">,
  invoiceId: Id<"billingInvoices">,
  lines: Array<{
    catalogItemId?: Id<"billingCatalog">;
    kind: "service" | "package" | "product";
    quantity: number;
  }>,
) {
  const stockLines: StockLine[] = [];
  for (const line of lines) {
    if (line.kind !== "product" || !line.catalogItemId) continue;
    const product = await ctx.db
      .query("inventoryProducts")
      .withIndex("by_branchId_and_linkedCatalogItemId", (q) =>
        q
          .eq("branchId", branchId)
          .eq("linkedCatalogItemId", line.catalogItemId),
      )
      .unique();
    if (product) {
      stockLines.push({ productId: product._id, quantity: line.quantity });
    }
  }
  await applyStockDeltas(
    ctx,
    staff,
    branchId,
    `pos_invoice:${invoiceId}`,
    "pos_invoice",
    invoiceId,
    "pos_sale",
    `POS sale from invoice ${invoiceId}`,
    stockLines,
  );
}
