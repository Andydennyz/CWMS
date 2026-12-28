import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { assertBranch } from "./lib/customers";
import { branchScope, requirePermission } from "./lib/access";
import { logAudit } from "./lib/audit";
import { changeInventoryStock } from "./lib/inventory";
import { nextNumber } from "./lib/counters";
import { fail, optionalText, requireText } from "./lib/errors";
import { DEFAULT_CARPET_STAGES } from "./shared/carpetWorkflow";

const MAX_QUANTITY = 1_000_000;
const MAX_CENTS = 1_000_000_000;
const workflowValidator = v.union(v.literal("car_wash"), v.literal("carpet"));

function quantity(value: number, label: string, allowZero = false) {
  if (
    !Number.isFinite(value) ||
    value < (allowZero ? 0 : 0.001) ||
    value > MAX_QUANTITY ||
    Math.abs(value * 1000 - Math.round(value * 1000)) > 0.0001
  ) {
    fail(
      "BAD_REQUEST",
      `${label} must be a valid quantity with up to 3 decimals`,
    );
  }
  return Math.round(value * 1000) / 1000;
}

function cents(value: number, label: string) {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_CENTS) {
    fail("BAD_REQUEST", `${label} must be a valid amount`);
  }
  return value;
}

async function productInBranch(
  ctx: Parameters<typeof requirePermission>[0],
  productId: Id<"inventoryProducts">,
  branchId: Id<"branches">,
) {
  const product = await ctx.db.get("inventoryProducts", productId);
  if (!product || product.branchId !== branchId) {
    fail("NOT_FOUND", "Inventory item not found");
  }
  return product;
}

export const workspace = query({
  args: { branchId: v.id("branches") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "inventory.view");
    branchScope(staff, args.branchId);
    const branch = await ctx.db.get("branches", args.branchId);
    if (!branch) fail("NOT_FOUND", "Branch not found");
    const [
      products,
      suppliers,
      purchaseOrders,
      movements,
      rules,
      washServices,
      carpetSettings,
      billingCatalog,
      business,
    ] = await Promise.all([
      ctx.db
        .query("inventoryProducts")
        .withIndex("by_branchId_and_sku", (q) =>
          q.eq("branchId", args.branchId),
        )
        .take(500),
      ctx.db
        .query("inventorySuppliers")
        .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
        .take(200),
      ctx.db
        .query("inventoryPurchaseOrders")
        .withIndex("by_branchId_and_createdAt", (q) =>
          q.eq("branchId", args.branchId),
        )
        .order("desc")
        .take(100),
      ctx.db
        .query("inventoryMovements")
        .withIndex("by_branchId_and_at", (q) => q.eq("branchId", args.branchId))
        .order("desc")
        .take(100),
      ctx.db
        .query("inventoryConsumptionRules")
        .withIndex("by_branchId_and_workflow", (q) =>
          q.eq("branchId", args.branchId),
        )
        .take(500),
      staff.employee.workspaceId
        ? ctx.db
            .query("washServices")
            .withIndex("by_workspaceId", (q) =>
              q.eq("workspaceId", staff.employee.workspaceId),
            )
            .take(200)
        : ctx.db.query("washServices").take(200),
      ctx.db
        .query("carpetWorkflowSettings")
        .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
        .unique(),
      ctx.db
        .query("billingCatalog")
        .withIndex("by_branchId_and_name", (q) =>
          q.eq("branchId", args.branchId),
        )
        .take(300),
      staff.employee.workspaceId
        ? ctx.db
            .query("businessSettings")
            .withIndex("by_workspaceId", (q) =>
              q.eq("workspaceId", staff.employee.workspaceId),
            )
            .first()
        : ctx.db.query("businessSettings").first(),
    ]);
    const supplierNames = new Map(
      suppliers.map((supplier) => [supplier._id, supplier.name]),
    );
    return {
      branch,
      products: products.sort((a, b) => a.name.localeCompare(b.name)),
      suppliers: suppliers.sort((a, b) => a.name.localeCompare(b.name)),
      purchaseOrders: purchaseOrders.map((order) => ({
        ...order,
        supplierName: supplierNames.get(order.supplierId) ?? order.supplierName,
      })),
      movements,
      rules,
      washServices: washServices
        .filter((service) => service.active)
        .sort((a, b) => a.name.localeCompare(b.name)),
      carpetStages: carpetSettings?.stages ?? [...DEFAULT_CARPET_STAGES],
      billingProducts: billingCatalog
        .filter((item) => item.active && item.kind === "product")
        .sort((a, b) => a.name.localeCompare(b.name)),
      currency: business?.currency ?? "KES",
    };
  },
});

export const saveProduct = mutation({
  args: {
    productId: v.optional(v.id("inventoryProducts")),
    branchId: v.id("branches"),
    name: v.string(),
    description: v.optional(v.string()),
    sku: v.string(),
    barcode: v.optional(v.string()),
    unit: v.string(),
    reorderLevel: v.number(),
    linkedCatalogItemId: v.optional(v.id("billingCatalog")),
    active: v.boolean(),
  },
  handler: async (ctx, args): Promise<Id<"inventoryProducts">> => {
    const staff = await requirePermission(ctx, "inventory.manage");
    await assertBranch(ctx, staff, args.branchId);
    const name = requireText(args.name, "Product name", 100);
    const sku = requireText(args.sku, "SKU", 50).toUpperCase();
    const barcode = optionalText(args.barcode, "Barcode", 100)?.toUpperCase();
    const unit = requireText(args.unit, "Unit", 30);
    const description = optionalText(args.description, "Description", 500);
    const reorderLevel = quantity(args.reorderLevel, "Reorder level", true);
    const current = args.productId
      ? await productInBranch(ctx, args.productId, args.branchId)
      : null;
    const duplicateSku = await ctx.db
      .query("inventoryProducts")
      .withIndex("by_branchId_and_sku", (q) =>
        q.eq("branchId", args.branchId).eq("sku", sku),
      )
      .first();
    if (duplicateSku && duplicateSku._id !== args.productId) {
      fail("CONFLICT", "That SKU is already used in this branch");
    }
    if (barcode) {
      const duplicateBarcode = await ctx.db
        .query("inventoryProducts")
        .withIndex("by_branchId_and_barcode", (q) =>
          q.eq("branchId", args.branchId).eq("barcode", barcode),
        )
        .first();
      if (duplicateBarcode && duplicateBarcode._id !== args.productId) {
        fail("CONFLICT", "That barcode is already used in this branch");
      }
    }
    if (args.linkedCatalogItemId) {
      const catalogItem = await ctx.db.get(
        "billingCatalog",
        args.linkedCatalogItemId,
      );
      if (
        !catalogItem ||
        !catalogItem.active ||
        catalogItem.kind !== "product" ||
        catalogItem.branchId !== args.branchId
      ) {
        fail("BAD_REQUEST", "Choose an active POS product from this branch");
      }
      const linkedProduct = await ctx.db
        .query("inventoryProducts")
        .withIndex("by_branchId_and_linkedCatalogItemId", (q) =>
          q
            .eq("branchId", args.branchId)
            .eq("linkedCatalogItemId", args.linkedCatalogItemId),
        )
        .first();
      if (linkedProduct && linkedProduct._id !== args.productId) {
        fail("CONFLICT", "That POS product is already linked to stock");
      }
    }
    const fields = {
      branchId: args.branchId,
      name,
      description,
      sku,
      barcode,
      unit,
      reorderLevel,
      linkedCatalogItemId: args.linkedCatalogItemId,
      active: args.active,
    };
    let productId = args.productId;
    if (productId) {
      await ctx.db.patch("inventoryProducts", productId, fields);
    } else {
      productId = await ctx.db.insert("inventoryProducts", {
        ...fields,
        onHand: 0,
      });
    }
    await logAudit(ctx, staff, {
      action: current ? "inventory.productUpdated" : "inventory.productCreated",
      entityType: "inventoryProduct",
      entityId: productId,
      summary: `${current ? "Updated" : "Created"} inventory item ${name}`,
      branchId: args.branchId,
    });
    return productId;
  },
});

export const adjustStock = mutation({
  args: {
    productId: v.id("inventoryProducts"),
    quantityChange: v.number(),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "inventory.adjust");
    const product = await ctx.db.get("inventoryProducts", args.productId);
    if (!product) fail("NOT_FOUND", "Inventory item not found");
    branchScope(staff, product.branchId);
    const change = quantity(
      Math.abs(args.quantityChange),
      "Adjustment quantity",
    );
    const signedChange = args.quantityChange < 0 ? -change : change;
    const reason = requireText(args.reason, "Adjustment reason", 300);
    await changeInventoryStock(
      ctx,
      staff,
      product,
      signedChange,
      "adjustment",
      reason,
    );
    await logAudit(ctx, staff, {
      action: "inventory.stockAdjusted",
      entityType: "inventoryProduct",
      entityId: product._id,
      summary: `Adjusted ${product.name} by ${signedChange} ${product.unit}`,
      branchId: product.branchId,
    });
    return null;
  },
});

export const saveSupplier = mutation({
  args: {
    supplierId: v.optional(v.id("inventorySuppliers")),
    branchId: v.id("branches"),
    name: v.string(),
    contactName: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    address: v.optional(v.string()),
    active: v.boolean(),
  },
  handler: async (ctx, args): Promise<Id<"inventorySuppliers">> => {
    const staff = await requirePermission(ctx, "inventory.manage");
    await assertBranch(ctx, staff, args.branchId);
    const name = requireText(args.name, "Supplier name", 100);
    const supplier = args.supplierId
      ? await ctx.db.get("inventorySuppliers", args.supplierId)
      : null;
    if (args.supplierId && (!supplier || supplier.branchId !== args.branchId)) {
      fail("NOT_FOUND", "Supplier not found");
    }
    const fields = {
      branchId: args.branchId,
      name,
      contactName: optionalText(args.contactName, "Contact name", 100),
      phone: optionalText(args.phone, "Phone", 30),
      email: optionalText(args.email, "Email", 160)?.toLowerCase(),
      address: optionalText(args.address, "Address", 300),
      active: args.active,
    };
    const supplierId = args.supplierId
      ? (await ctx.db.patch("inventorySuppliers", args.supplierId, fields),
        args.supplierId)
      : await ctx.db.insert("inventorySuppliers", fields);
    await logAudit(ctx, staff, {
      action: supplier
        ? "inventory.supplierUpdated"
        : "inventory.supplierCreated",
      entityType: "inventorySupplier",
      entityId: supplierId,
      summary: `${supplier ? "Updated" : "Created"} supplier ${name}`,
      branchId: args.branchId,
    });
    return supplierId;
  },
});

export const saveConsumptionRule = mutation({
  args: {
    ruleId: v.optional(v.id("inventoryConsumptionRules")),
    branchId: v.id("branches"),
    productId: v.id("inventoryProducts"),
    workflow: workflowValidator,
    washServiceId: v.optional(v.id("washServices")),
    stageKey: v.optional(v.string()),
    quantity: v.number(),
    active: v.boolean(),
  },
  handler: async (ctx, args): Promise<Id<"inventoryConsumptionRules">> => {
    const staff = await requirePermission(ctx, "inventory.manage");
    await assertBranch(ctx, staff, args.branchId);
    const product = await productInBranch(ctx, args.productId, args.branchId);
    if (!product.active) fail("BAD_REQUEST", "Activate the stock item first");
    const amount = quantity(args.quantity, "Consumption amount");
    let washServiceId: Id<"washServices"> | undefined;
    let stageKey: string | undefined;
    if (args.workflow === "car_wash") {
      if (!args.washServiceId || args.stageKey) {
        fail("BAD_REQUEST", "Choose a car-wash service for this rule");
      }
      const service = await ctx.db.get("washServices", args.washServiceId);
      if (
        !service ||
        !service.active ||
        (staff.employee.workspaceId &&
          service.workspaceId !== staff.employee.workspaceId)
      ) {
        fail("BAD_REQUEST", "Choose an active car-wash service or package");
      }
      washServiceId = service._id;
    } else {
      if (!args.stageKey || args.washServiceId) {
        fail("BAD_REQUEST", "Choose a carpet processing stage for this rule");
      }
      const settings = await ctx.db
        .query("carpetWorkflowSettings")
        .withIndex("by_branchId", (q) => q.eq("branchId", args.branchId))
        .unique();
      const stages = settings?.stages ?? [...DEFAULT_CARPET_STAGES];
      if (!stages.some((stage) => stage.key === args.stageKey)) {
        fail("BAD_REQUEST", "Choose a current carpet processing stage");
      }
      stageKey = args.stageKey;
    }
    const rules = await ctx.db
      .query("inventoryConsumptionRules")
      .withIndex("by_branchId_and_workflow", (q) =>
        q.eq("branchId", args.branchId).eq("workflow", args.workflow),
      )
      .take(500);
    const duplicate = rules.find(
      (rule) =>
        rule._id !== args.ruleId &&
        rule.productId === args.productId &&
        (args.workflow === "car_wash"
          ? rule.washServiceId === washServiceId
          : rule.stageKey === stageKey),
    );
    if (duplicate) {
      fail(
        "CONFLICT",
        "A consumption rule already exists for that item and service or stage",
      );
    }
    const current = args.ruleId
      ? await ctx.db.get("inventoryConsumptionRules", args.ruleId)
      : null;
    if (args.ruleId && (!current || current.branchId !== args.branchId)) {
      fail("NOT_FOUND", "Consumption rule not found");
    }
    const fields = {
      branchId: args.branchId,
      productId: args.productId,
      workflow: args.workflow,
      washServiceId,
      stageKey,
      quantity: amount,
      active: args.active,
    };
    const ruleId = args.ruleId
      ? (await ctx.db.patch("inventoryConsumptionRules", args.ruleId, fields),
        args.ruleId)
      : await ctx.db.insert("inventoryConsumptionRules", fields);
    await logAudit(ctx, staff, {
      action: current
        ? "inventory.consumptionRuleUpdated"
        : "inventory.consumptionRuleCreated",
      entityType: "inventoryConsumptionRule",
      entityId: ruleId,
      summary: `${current ? "Updated" : "Created"} ${args.workflow} consumption rule for ${product.name}`,
      branchId: args.branchId,
    });
    return ruleId;
  },
});

export const createPurchaseOrder = mutation({
  args: {
    branchId: v.id("branches"),
    supplierId: v.id("inventorySuppliers"),
    items: v.array(
      v.object({
        productId: v.id("inventoryProducts"),
        quantity: v.number(),
        unitCostCents: v.number(),
      }),
    ),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"inventoryPurchaseOrders">> => {
    const staff = await requirePermission(ctx, "inventory.manage");
    await assertBranch(ctx, staff, args.branchId);
    if (args.items.length < 1 || args.items.length > 50) {
      fail("BAD_REQUEST", "Add between one and fifty purchase order items");
    }
    const supplier = await ctx.db.get("inventorySuppliers", args.supplierId);
    if (!supplier || !supplier.active || supplier.branchId !== args.branchId) {
      fail("BAD_REQUEST", "Choose an active supplier from this branch");
    }
    const seen = new Set<string>();
    const items: Array<{
      productId: Id<"inventoryProducts">;
      productName: string;
      sku: string;
      unit: string;
      quantity: number;
      receivedQuantity: number;
      unitCostCents: number;
    }> = [];
    for (const item of args.items) {
      if (seen.has(item.productId)) {
        fail("BAD_REQUEST", "A product can appear only once on an order");
      }
      seen.add(item.productId);
      const product = await productInBranch(ctx, item.productId, args.branchId);
      if (!product.active) fail("BAD_REQUEST", `${product.name} is inactive`);
      items.push({
        productId: product._id,
        productName: product.name,
        sku: product.sku,
        unit: product.unit,
        quantity: quantity(item.quantity, "Order quantity"),
        receivedQuantity: 0,
        unitCostCents: cents(item.unitCostCents, "Unit cost"),
      });
    }
    const number = await nextNumber(ctx, "PO", staff.employee.workspaceId);
    const createdAt = new Date().toISOString();
    const orderId = await ctx.db.insert("inventoryPurchaseOrders", {
      number,
      branchId: args.branchId,
      supplierId: supplier._id,
      supplierName: supplier.name,
      status: "ordered",
      items,
      notes: optionalText(args.notes, "Order notes", 500),
      createdAt,
      createdByEmployeeId: staff.employee._id,
      createdByName: staff.employee.fullName,
    });
    await logAudit(ctx, staff, {
      action: "inventory.purchaseOrderCreated",
      entityType: "inventoryPurchaseOrder",
      entityId: orderId,
      summary: `Created purchase order ${number} for ${supplier.name}`,
      branchId: args.branchId,
    });
    return orderId;
  },
});

export const receivePurchaseOrder = mutation({
  args: {
    orderId: v.id("inventoryPurchaseOrders"),
    items: v.array(
      v.object({
        productId: v.id("inventoryProducts"),
        quantity: v.number(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "inventory.receive");
    const order = await ctx.db.get("inventoryPurchaseOrders", args.orderId);
    if (!order) fail("NOT_FOUND", "Purchase order not found");
    branchScope(staff, order.branchId);
    if (order.status === "cancelled" || order.status === "received") {
      fail("CONFLICT", "This purchase order cannot receive more stock");
    }
    if (args.items.length < 1 || args.items.length > 50) {
      fail("BAD_REQUEST", "Choose at least one purchase order item");
    }
    const lines = [...order.items];
    const seen = new Set<string>();
    for (const requested of args.items) {
      if (seen.has(requested.productId)) {
        fail("BAD_REQUEST", "A product can appear only once per receipt");
      }
      seen.add(requested.productId);
      const index = lines.findIndex(
        (line) => line.productId === requested.productId,
      );
      if (index < 0) fail("BAD_REQUEST", "Item is not on this purchase order");
      const receivedNow = quantity(requested.quantity, "Received quantity");
      const line = lines[index];
      if (line.receivedQuantity + receivedNow > line.quantity + 0.0005) {
        fail(
          "BAD_REQUEST",
          `Received quantity exceeds the order for ${line.productName}`,
        );
      }
      const product = await productInBranch(
        ctx,
        line.productId,
        order.branchId,
      );
      await changeInventoryStock(
        ctx,
        staff,
        product,
        receivedNow,
        "purchase",
        `Received on purchase order ${order.number}`,
        "purchase_order",
        order._id,
      );
      lines[index] = {
        ...line,
        receivedQuantity:
          Math.round((line.receivedQuantity + receivedNow) * 1000) / 1000,
      };
    }
    const fullyReceived = lines.every(
      (line) => line.receivedQuantity >= line.quantity - 0.0005,
    );
    await ctx.db.patch("inventoryPurchaseOrders", order._id, {
      items: lines,
      status: fullyReceived ? "received" : "partially_received",
    });
    await logAudit(ctx, staff, {
      action: "inventory.purchaseOrderReceived",
      entityType: "inventoryPurchaseOrder",
      entityId: order._id,
      summary: `Received stock for purchase order ${order.number}`,
      branchId: order.branchId,
    });
    return null;
  },
});

export const cancelPurchaseOrder = mutation({
  args: { orderId: v.id("inventoryPurchaseOrders") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "inventory.manage");
    const order = await ctx.db.get("inventoryPurchaseOrders", args.orderId);
    if (!order) fail("NOT_FOUND", "Purchase order not found");
    branchScope(staff, order.branchId);
    if (
      order.status !== "ordered" ||
      order.items.some((item) => item.receivedQuantity > 0)
    ) {
      fail("CONFLICT", "Only unreceived purchase orders can be cancelled");
    }
    await ctx.db.patch("inventoryPurchaseOrders", order._id, {
      status: "cancelled",
    });
    await logAudit(ctx, staff, {
      action: "inventory.purchaseOrderCancelled",
      entityType: "inventoryPurchaseOrder",
      entityId: order._id,
      summary: `Cancelled purchase order ${order.number}`,
      branchId: order.branchId,
    });
    return null;
  },
});
