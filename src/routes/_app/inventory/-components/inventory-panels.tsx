import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Check, Pencil, Plus, Search, X } from "lucide-react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { parseMoney } from "@/convex/shared/money.ts";
import { useMoney } from "@/hooks/use-money.ts";
import { errorMessage } from "@/lib/errors.ts";

export type InventoryWorkspace = {
  branch: Doc<"branches">;
  products: Doc<"inventoryProducts">[];
  suppliers: Doc<"inventorySuppliers">[];
  purchaseOrders: Array<
    Doc<"inventoryPurchaseOrders"> & { supplierName: string }
  >;
  movements: Doc<"inventoryMovements">[];
  rules: Doc<"inventoryConsumptionRules">[];
  washServices: Doc<"washServices">[];
  carpetStages: Array<{ key: string; name: string }>;
  billingProducts: Doc<"billingCatalog">[];
  currency: string;
};

function SelectField({
  label,
  value,
  onChange,
  options,
  disabled,
  required = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  disabled?: boolean;
  required?: boolean;
}) {
  return (
    <label className="space-y-1.5 text-sm">
      <span className="font-medium">{label}</span>
      <select
        className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        required={required}
      >
        <option value="">Select…</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function TextField({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  required = false,
  min,
  step,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  required?: boolean;
  min?: string;
  step?: string;
  disabled?: boolean;
}) {
  return (
    <label className="space-y-1.5 text-sm">
      <span className="font-medium">{label}</span>
      <Input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        required={required}
        min={min}
        step={step}
        disabled={disabled}
      />
    </label>
  );
}

function FieldGrid({ children }: { children: ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2">{children}</div>;
}

export function ProductPanel({
  branchId,
  workspace,
  canManage,
  canAdjust,
}: {
  branchId: Id<"branches">;
  workspace: InventoryWorkspace;
  canManage: boolean;
  canAdjust: boolean;
}) {
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<
    Doc<"inventoryProducts"> | null | undefined
  >(undefined);
  const [adjusting, setAdjusting] = useState<Doc<"inventoryProducts"> | null>(
    null,
  );
  const products = workspace.products.filter((product) => {
    const term = search.trim().toLowerCase();
    return (
      !term ||
      product.name.toLowerCase().includes(term) ||
      product.sku.toLowerCase().includes(term) ||
      product.barcode?.toLowerCase().includes(term)
    );
  });

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg font-semibold">
            Products and barcodes
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Scan a barcode into search or find products by name or SKU. Only
            linked POS products are deducted at checkout.
          </p>
        </div>
        {canManage ? (
          <Button onClick={() => setEditing(null)}>
            <Plus />
            Add product
          </Button>
        ) : null}
      </div>
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-9"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Scan barcode or search name / SKU"
          aria-label="Scan barcode or search inventory"
          autoComplete="off"
        />
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead>SKU / barcode</TableHead>
              <TableHead>POS item</TableHead>
              <TableHead className="text-right">On hand</TableHead>
              <TableHead className="text-right">Reorder at</TableHead>
              {canManage || canAdjust ? <TableHead /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {products.map((product) => {
              const low =
                product.active && product.onHand <= product.reorderLevel;
              const linked = workspace.billingProducts.find(
                (item) => item._id === product.linkedCatalogItemId,
              );
              return (
                <TableRow key={product._id}>
                  <TableCell>
                    <div className="font-medium">{product.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {product.active ? product.unit : "Inactive"}
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    <div>{product.sku}</div>
                    <div className="text-muted-foreground">
                      {product.barcode ?? "No barcode"}
                    </div>
                  </TableCell>
                  <TableCell>{linked?.name ?? "Not linked"}</TableCell>
                  <TableCell
                    className={`text-right font-mono ${low ? "text-destructive" : ""}`}
                  >
                    {product.onHand} {product.unit}
                    {low ? (
                      <Badge variant="destructive" className="ml-2">
                        Low
                      </Badge>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {product.reorderLevel} {product.unit}
                  </TableCell>
                  {canManage || canAdjust ? (
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        {canAdjust ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setAdjusting(product)}
                          >
                            Adjust
                          </Button>
                        ) : null}
                        {canManage ? (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Edit ${product.name}`}
                            onClick={() => setEditing(product)}
                          >
                            <Pencil />
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
            {products.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={canManage || canAdjust ? 6 : 5}
                  className="py-8 text-center text-muted-foreground"
                >
                  {workspace.products.length === 0
                    ? "No inventory products yet."
                    : "No products match that scan or search."}
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        Purchase-order costs are recorded per receipt and are not shown to POS
        cashiers.
      </p>
      <Dialog
        open={editing !== undefined}
        onOpenChange={(open) => {
          if (!open) setEditing(undefined);
        }}
      >
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editing ? "Edit inventory product" : "Add inventory product"}
            </DialogTitle>
          </DialogHeader>
          <ProductForm
            branchId={branchId}
            product={editing ?? undefined}
            workspace={workspace}
            onDone={() => setEditing(undefined)}
          />
        </DialogContent>
      </Dialog>
      <StockAdjustmentDialog
        product={adjusting}
        onClose={() => setAdjusting(null)}
      />
    </section>
  );
}

function ProductForm({
  branchId,
  product,
  workspace,
  onDone,
}: {
  branchId: Id<"branches">;
  product?: Doc<"inventoryProducts">;
  workspace: InventoryWorkspace;
  onDone: () => void;
}) {
  const save = useMutation(api.inventory.saveProduct);
  const [name, setName] = useState(product?.name ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [sku, setSku] = useState(product?.sku ?? "");
  const [barcode, setBarcode] = useState(product?.barcode ?? "");
  const [unit, setUnit] = useState(product?.unit ?? "piece");
  const [reorderLevel, setReorderLevel] = useState(
    String(product?.reorderLevel ?? 0),
  );
  const [linkedCatalogItemId, setLinkedCatalogItemId] = useState(
    product?.linkedCatalogItemId ?? "",
  );
  const [active, setActive] = useState(product?.active ?? true);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await save({
        productId: product?._id,
        branchId,
        name,
        description: description || undefined,
        sku,
        barcode: barcode || undefined,
        unit,
        reorderLevel: Number(reorderLevel),
        linkedCatalogItemId: workspace.billingProducts.find(
          (item) => item._id === linkedCatalogItemId,
        )?._id,
        active,
      });
      toast.success(
        product ? "Inventory product updated" : "Inventory product added",
      );
      onDone();
    } catch (error) {
      toast.error(errorMessage(error, "Could not save inventory product"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={(event) => void submit(event)}>
      <FieldGrid>
        <TextField
          label="Product name"
          value={name}
          onChange={setName}
          required
        />
        <TextField label="SKU" value={sku} onChange={setSku} required />
        <TextField label="Barcode" value={barcode} onChange={setBarcode} />
        <TextField
          label="Unit"
          value={unit}
          onChange={setUnit}
          required
          placeholder="piece, litre, kg…"
        />
        <TextField
          label="Reorder threshold"
          type="number"
          min="0"
          step="0.001"
          value={reorderLevel}
          onChange={setReorderLevel}
          required
        />
        <SelectField
          label="Link to POS product"
          value={linkedCatalogItemId}
          onChange={setLinkedCatalogItemId}
          options={workspace.billingProducts.map((item) => ({
            value: item._id,
            label: item.name,
          }))}
        />
      </FieldGrid>
      <TextField
        label="Description"
        value={description}
        onChange={setDescription}
        placeholder="Optional notes about this item"
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={active}
          onChange={(event) => setActive(event.target.checked)}
        />
        Active and available for stock use
      </label>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          Save product
        </Button>
      </div>
    </form>
  );
}

function StockAdjustmentDialog({
  product,
  onClose,
}: {
  product: Doc<"inventoryProducts"> | null;
  onClose: () => void;
}) {
  const adjust = useMutation(api.inventory.adjustStock);
  const [direction, setDirection] = useState("add");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!product) return;
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Enter a quantity greater than zero");
      return;
    }
    setSaving(true);
    try {
      await adjust({
        productId: product._id,
        quantityChange: direction === "add" ? value : -value,
        reason,
      });
      toast.success("Stock adjustment recorded");
      setAmount("");
      setReason("");
      onClose();
    } catch (error) {
      toast.error(errorMessage(error, "Could not adjust stock"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={product !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Adjust {product?.name ?? "stock"}</DialogTitle>
        </DialogHeader>
        {product ? (
          <form className="space-y-4" onSubmit={(event) => void submit(event)}>
            <p className="text-sm text-muted-foreground">
              Current quantity: {product.onHand} {product.unit}
            </p>
            <SelectField
              label="Adjustment"
              value={direction}
              onChange={setDirection}
              options={[
                { value: "add", label: "Add stock" },
                { value: "remove", label: "Remove stock" },
              ]}
            />
            <TextField
              label={`Quantity (${product.unit})`}
              type="number"
              min="0.001"
              step="0.001"
              value={amount}
              onChange={setAmount}
              required
            />
            <TextField
              label="Reason"
              value={reason}
              onChange={setReason}
              required
              placeholder="Stock count, damage, expiry…"
            />
            <div className="flex justify-end">
              <Button type="submit" disabled={saving}>
                Record adjustment
              </Button>
            </div>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function RulesPanel({
  branchId,
  workspace,
  canManage,
}: {
  branchId: Id<"branches">;
  workspace: InventoryWorkspace;
  canManage: boolean;
}) {
  const save = useMutation(api.inventory.saveConsumptionRule);
  const [editing, setEditing] =
    useState<Doc<"inventoryConsumptionRules"> | null>(null);
  const [workflow, setWorkflow] = useState<"car_wash" | "carpet">("car_wash");
  const [productId, setProductId] = useState("");
  const [washServiceId, setWashServiceId] = useState("");
  const [stageKey, setStageKey] = useState("");
  const [amount, setAmount] = useState("1");
  const [saving, setSaving] = useState(false);
  const activeProducts = workspace.products.filter((product) => product.active);

  function startEdit(rule: Doc<"inventoryConsumptionRules">) {
    setEditing(rule);
    setWorkflow(rule.workflow);
    setProductId(rule.productId);
    setWashServiceId(rule.washServiceId ?? "");
    setStageKey(rule.stageKey ?? "");
    setAmount(String(rule.quantity));
  }

  function reset() {
    setEditing(null);
    setProductId("");
    setWashServiceId("");
    setStageKey("");
    setAmount("1");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const product = activeProducts.find((item) => item._id === productId);
    const service = workspace.washServices.find(
      (item) => item._id === washServiceId,
    );
    if (!product || (workflow === "car_wash" && !service)) {
      toast.error("Choose a stock item and service or stage");
      return;
    }
    setSaving(true);
    try {
      await save({
        ruleId: editing?._id,
        branchId,
        productId: product._id,
        workflow,
        washServiceId: workflow === "car_wash" ? service?._id : undefined,
        stageKey: workflow === "carpet" ? stageKey : undefined,
        quantity: Number(amount),
        active: true,
      });
      toast.success(
        editing ? "Consumption rule updated" : "Consumption rule added",
      );
      reset();
    } catch (error) {
      toast.error(errorMessage(error, "Could not save consumption rule"));
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(rule: Doc<"inventoryConsumptionRules">) {
    try {
      await save({
        ruleId: rule._id,
        branchId,
        productId: rule.productId,
        workflow: rule.workflow,
        washServiceId: rule.washServiceId,
        stageKey: rule.stageKey,
        quantity: rule.quantity,
        active: !rule.active,
      });
      toast.success(
        rule.active ? "Consumption rule disabled" : "Consumption rule enabled",
      );
    } catch (error) {
      toast.error(errorMessage(error, "Could not update consumption rule"));
    }
  }

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
      <div>
        <h2 className="font-heading text-lg font-semibold">
          Consumption rules
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Supplies are deducted when a wash job first enters Washing or when a
          carpet reaches the selected processing stage. Insufficient stock
          blocks that workflow step.
        </p>
      </div>
      {canManage ? (
        <form
          className="space-y-3 rounded-lg border p-4"
          onSubmit={(event) => void submit(event)}
        >
          <FieldGrid>
            <SelectField
              label="Workflow"
              value={workflow}
              onChange={(value) => {
                if (value === "car_wash" || value === "carpet") {
                  setWorkflow(value);
                  setEditing(null);
                  setWashServiceId("");
                  setStageKey("");
                }
              }}
              options={[
                { value: "car_wash", label: "Car-wash jobs" },
                { value: "carpet", label: "Carpet processing" },
              ]}
            />
            <SelectField
              label="Stock item"
              value={productId}
              onChange={setProductId}
              options={activeProducts.map((product) => ({
                value: product._id,
                label: `${product.name} (${product.unit})`,
              }))}
              required
            />
            {workflow === "car_wash" ? (
              <SelectField
                label="Wash service"
                value={washServiceId}
                onChange={setWashServiceId}
                options={workspace.washServices.map((service) => ({
                  value: service._id,
                  label: service.name,
                }))}
                required
              />
            ) : (
              <SelectField
                label="Carpet stage"
                value={stageKey}
                onChange={setStageKey}
                options={workspace.carpetStages.map((stage) => ({
                  value: stage.key,
                  label: stage.name,
                }))}
                required
              />
            )}
            <TextField
              label="Quantity per service / carpet"
              type="number"
              min="0.001"
              step="0.001"
              value={amount}
              onChange={setAmount}
              required
            />
          </FieldGrid>
          <div className="flex justify-end gap-2">
            {editing ? (
              <Button type="button" variant="outline" onClick={reset}>
                Cancel edit
              </Button>
            ) : null}
            <Button type="submit" disabled={saving}>
              {editing ? "Save rule" : "Add rule"}
            </Button>
          </div>
        </form>
      ) : null}
      <div className="space-y-2">
        {workspace.rules.map((rule) => {
          const product = workspace.products.find(
            (item) => item._id === rule.productId,
          );
          const target =
            rule.workflow === "car_wash"
              ? workspace.washServices.find(
                  (item) => item._id === rule.washServiceId,
                )?.name
              : workspace.carpetStages.find(
                  (stage) => stage.key === rule.stageKey,
                )?.name;
          return (
            <div
              key={rule._id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
            >
              <div>
                <div className="font-medium">
                  {product?.name ?? "Unknown stock item"} · {rule.quantity}{" "}
                  {product?.unit ?? ""}
                </div>
                <div className="text-xs text-muted-foreground">
                  {rule.workflow === "car_wash" ? "Car wash" : "Carpet"} ·{" "}
                  {target ?? "Stage unavailable"}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={rule.active ? "secondary" : "outline"}>
                  {rule.active ? "Active" : "Disabled"}
                </Badge>
                {canManage ? (
                  <>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Edit consumption rule"
                      onClick={() => startEdit(rule)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void toggleActive(rule)}
                    >
                      {rule.active ? "Disable" : "Enable"}
                    </Button>
                  </>
                ) : null}
              </div>
            </div>
          );
        })}
        {workspace.rules.length === 0 ? (
          <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
            No consumption rules configured.
          </p>
        ) : null}
      </div>
    </section>
  );
}

export function LowStockPanel({
  workspace,
  canAdjust,
}: {
  workspace: InventoryWorkspace;
  canAdjust: boolean;
}) {
  const [adjusting, setAdjusting] = useState<Doc<"inventoryProducts"> | null>(
    null,
  );
  const products = workspace.products.filter(
    (product) => product.active && product.onHand <= product.reorderLevel,
  );
  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
      <div>
        <h2 className="font-heading text-lg font-semibold">Low-stock alerts</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Items at or below their reorder threshold.
        </p>
      </div>
      {products.length === 0 ? (
        <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
          No products are currently at or below their reorder threshold.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead className="text-right">On hand</TableHead>
                <TableHead className="text-right">Reorder at</TableHead>
                {canAdjust ? <TableHead /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {products.map((product) => (
                <TableRow key={product._id}>
                  <TableCell className="font-medium">{product.name}</TableCell>
                  <TableCell className="font-mono text-xs">
                    {product.sku}
                  </TableCell>
                  <TableCell className="text-right font-mono text-destructive">
                    {product.onHand} {product.unit}
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {product.reorderLevel} {product.unit}
                  </TableCell>
                  {canAdjust ? (
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setAdjusting(product)}
                      >
                        Adjust
                      </Button>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <StockAdjustmentDialog
        product={adjusting}
        onClose={() => setAdjusting(null)}
      />
    </section>
  );
}

export function MovementPanel({
  workspace,
}: {
  workspace: InventoryWorkspace;
}) {
  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
      <div>
        <h2 className="font-heading text-lg font-semibold">Stock movements</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          The latest 100 receipts, adjustments, service usage, and POS sales for
          this branch.
        </p>
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Product</TableHead>
              <TableHead>Type / reason</TableHead>
              <TableHead className="text-right">Change</TableHead>
              <TableHead className="text-right">Balance</TableHead>
              <TableHead>Staff</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {workspace.movements.map((movement) => (
              <TableRow key={movement._id}>
                <TableCell className="whitespace-nowrap text-xs">
                  {new Date(movement.at).toLocaleString()}
                </TableCell>
                <TableCell className="font-medium">
                  {movement.productName}
                </TableCell>
                <TableCell>
                  <div className="capitalize">
                    {movement.type.replaceAll("_", " ")}
                  </div>
                  <div className="max-w-xs truncate text-xs text-muted-foreground">
                    {movement.reason}
                  </div>
                </TableCell>
                <TableCell
                  className={`text-right font-mono ${movement.quantityChange < 0 ? "text-destructive" : "text-emerald-700"}`}
                >
                  {movement.quantityChange > 0 ? "+" : ""}
                  {movement.quantityChange}
                </TableCell>
                <TableCell className="text-right font-mono">
                  {movement.quantityAfter}
                </TableCell>
                <TableCell>{movement.employeeName}</TableCell>
              </TableRow>
            ))}
            {workspace.movements.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="py-8 text-center text-muted-foreground"
                >
                  No stock movements recorded yet.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

export function SuppliersPanel({
  branchId,
  workspace,
  canManage,
}: {
  branchId: Id<"branches">;
  workspace: InventoryWorkspace;
  canManage: boolean;
}) {
  const save = useMutation(api.inventory.saveSupplier);
  const [editing, setEditing] = useState<Doc<"inventorySuppliers"> | null>(
    null,
  );
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  function begin(supplier?: Doc<"inventorySuppliers">) {
    setEditing(supplier ?? null);
    setCreating(true);
    setName(supplier?.name ?? "");
    setContactName(supplier?.contactName ?? "");
    setPhone(supplier?.phone ?? "");
    setEmail(supplier?.email ?? "");
    setAddress(supplier?.address ?? "");
    setActive(supplier?.active ?? true);
  }

  function reset() {
    setCreating(false);
    setEditing(null);
    setName("");
    setContactName("");
    setPhone("");
    setEmail("");
    setAddress("");
    setActive(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await save({
        supplierId: editing?._id,
        branchId,
        name,
        contactName: contactName || undefined,
        phone: phone || undefined,
        email: email || undefined,
        address: address || undefined,
        active,
      });
      toast.success(editing ? "Supplier updated" : "Supplier added");
      reset();
    } catch (error) {
      toast.error(errorMessage(error, "Could not save supplier"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg font-semibold">Suppliers</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Keep supplier contacts branch-specific for purchase orders.
          </p>
        </div>
        {canManage ? (
          <Button onClick={() => begin()}>
            <Plus />
            Add supplier
          </Button>
        ) : null}
      </div>
      {creating ? (
        <form
          className="space-y-3 rounded-lg border p-4"
          onSubmit={(event) => void submit(event)}
        >
          <FieldGrid>
            <TextField
              label="Supplier name"
              value={name}
              onChange={setName}
              required
            />
            <TextField
              label="Contact person"
              value={contactName}
              onChange={setContactName}
            />
            <TextField label="Phone" value={phone} onChange={setPhone} />
            <TextField
              label="Email"
              value={email}
              onChange={setEmail}
              type="email"
            />
          </FieldGrid>
          <TextField label="Address" value={address} onChange={setAddress} />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={active}
              onChange={(event) => setActive(event.target.checked)}
            />
            Active supplier
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={reset}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              Save supplier
            </Button>
          </div>
        </form>
      ) : null}
      <div className="divide-y rounded-lg border">
        {workspace.suppliers.map((supplier) => (
          <div
            key={supplier._id}
            className="flex flex-wrap items-center justify-between gap-3 p-3"
          >
            <div>
              <div className="flex items-center gap-2 font-medium">
                {supplier.name}
                {!supplier.active ? (
                  <Badge variant="outline">Inactive</Badge>
                ) : null}
              </div>
              <div className="text-xs text-muted-foreground">
                {[supplier.contactName, supplier.phone, supplier.email]
                  .filter(Boolean)
                  .join(" · ") || "No contact details"}
              </div>
            </div>
            {canManage ? (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Edit ${supplier.name}`}
                onClick={() => begin(supplier)}
              >
                <Pencil />
              </Button>
            ) : null}
          </div>
        ))}
        {workspace.suppliers.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">
            No suppliers have been added.
          </p>
        ) : null}
      </div>
    </section>
  );
}

type OrderLine = { productId: string; quantity: string; unitCost: string };

export function PurchaseOrdersPanel({
  branchId,
  workspace,
  canManage,
  canReceive,
}: {
  branchId: Id<"branches">;
  workspace: InventoryWorkspace;
  canManage: boolean;
  canReceive: boolean;
}) {
  const create = useMutation(api.inventory.createPurchaseOrder);
  const [lines, setLines] = useState<OrderLine[]>([
    { productId: "", quantity: "1", unitCost: "" },
  ]);
  const [supplierId, setSupplierId] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const suppliers = workspace.suppliers.filter((supplier) => supplier.active);
  const products = workspace.products.filter((product) => product.active);

  function updateLine(index: number, patch: Partial<OrderLine>) {
    setLines((current) =>
      current.map((line, i) => (i === index ? { ...line, ...patch } : line)),
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supplier = suppliers.find((item) => item._id === supplierId);
    if (!supplier) {
      toast.error("Choose a supplier");
      return;
    }
    const items = lines.map((line) => {
      const product = products.find((item) => item._id === line.productId);
      const unitCostCents = parseMoney(line.unitCost);
      if (
        !product ||
        !Number.isFinite(Number(line.quantity)) ||
        Number(line.quantity) <= 0 ||
        unitCostCents === null
      ) {
        return null;
      }
      return {
        productId: product._id,
        quantity: Number(line.quantity),
        unitCostCents,
      };
    });
    const validItems = items.filter(
      (item): item is NonNullable<typeof item> => item !== null,
    );
    if (validItems.length !== lines.length) {
      toast.error("Complete each product, quantity, and valid unit cost");
      return;
    }
    setSaving(true);
    try {
      await create({
        branchId,
        supplierId: supplier._id,
        items: validItems,
        notes: notes || undefined,
      });
      toast.success("Purchase order created");
      setLines([{ productId: "", quantity: "1", unitCost: "" }]);
      setNotes("");
    } catch (error) {
      toast.error(errorMessage(error, "Could not create purchase order"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
      <div>
        <h2 className="font-heading text-lg font-semibold">Purchase orders</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Create orders and receive them in full or in multiple deliveries.
          Received quantities update stock immediately.
        </p>
      </div>
      {canManage ? (
        <form
          className="space-y-3 rounded-lg border p-4"
          onSubmit={(event) => void submit(event)}
        >
          <SelectField
            label="Supplier"
            value={supplierId}
            onChange={setSupplierId}
            options={suppliers.map((supplier) => ({
              value: supplier._id,
              label: supplier.name,
            }))}
            required
          />
          {lines.map((line, index) => (
            <div
              key={index}
              className="grid gap-2 rounded-md border p-3 sm:grid-cols-[2fr_1fr_1fr_auto]"
            >
              <SelectField
                label="Product"
                value={line.productId}
                onChange={(value) => updateLine(index, { productId: value })}
                options={products.map((product) => ({
                  value: product._id,
                  label: `${product.name} (${product.unit})`,
                }))}
                required
              />
              <TextField
                label="Quantity"
                type="number"
                min="0.001"
                step="0.001"
                value={line.quantity}
                onChange={(value) => updateLine(index, { quantity: value })}
                required
              />
              <TextField
                label={`Unit cost (${workspace.currency})`}
                type="number"
                min="0"
                step="0.01"
                value={line.unitCost}
                onChange={(value) => updateLine(index, { unitCost: value })}
                required
              />
              {lines.length > 1 ? (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="self-end"
                  aria-label="Remove item"
                  onClick={() =>
                    setLines((current) => current.filter((_, i) => i !== index))
                  }
                >
                  <X />
                </Button>
              ) : null}
            </div>
          ))}
          <TextField
            label="Order notes"
            value={notes}
            onChange={setNotes}
            placeholder="Optional delivery details"
          />
          <div className="flex flex-wrap justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                setLines((current) => [
                  ...current,
                  { productId: "", quantity: "1", unitCost: "" },
                ])
              }
              disabled={lines.length >= 50}
            >
              <Plus />
              Add item
            </Button>
            <Button
              type="submit"
              disabled={
                saving || suppliers.length === 0 || products.length === 0
              }
            >
              Create purchase order
            </Button>
          </div>
          {suppliers.length === 0 || products.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Add an active supplier and product before creating an order.
            </p>
          ) : null}
        </form>
      ) : null}
      <div className="space-y-3">
        {workspace.purchaseOrders.map((order) => (
          <PurchaseOrderCard
            key={order._id}
            order={order}
            canReceive={canReceive}
            canManage={canManage}
          />
        ))}
        {workspace.purchaseOrders.length === 0 ? (
          <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
            No purchase orders have been created.
          </p>
        ) : null}
      </div>
    </section>
  );
}

function PurchaseOrderCard({
  order,
  canReceive,
  canManage,
}: {
  order: InventoryWorkspace["purchaseOrders"][number];
  canReceive: boolean;
  canManage: boolean;
}) {
  const money = useMoney();
  const cancel = useMutation(api.inventory.cancelPurchaseOrder);
  const [busy, setBusy] = useState(false);
  const total = order.items.reduce(
    (sum, line) => sum + line.quantity * line.unitCostCents,
    0,
  );
  const statusLabel = order.status.replaceAll("_", " ");

  async function cancelOrder() {
    setBusy(true);
    try {
      await cancel({ orderId: order._id });
      toast.success(`Purchase order ${order.number} cancelled`);
    } catch (error) {
      toast.error(errorMessage(error, "Could not cancel purchase order"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 font-medium">
            {order.number}
            <Badge
              variant={order.status === "received" ? "secondary" : "outline"}
            >
              {statusLabel}
            </Badge>
          </div>
          <div className="text-sm text-muted-foreground">
            {order.supplierName} ·{" "}
            {new Date(order.createdAt).toLocaleDateString()}
          </div>
        </div>
        <div className="text-right text-sm">
          <div className="font-mono">{money(Math.round(total))}</div>
          {canManage && order.status === "ordered" ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive"
              onClick={() => void cancelOrder()}
              disabled={busy}
            >
              Cancel order
            </Button>
          ) : null}
        </div>
      </div>
      <div className="divide-y rounded-md border">
        {order.items.map((line) => (
          <div
            key={line.productId}
            className="flex flex-wrap items-center justify-between gap-3 p-3"
          >
            <div>
              <div className="font-medium">{line.productName}</div>
              <div className="text-xs text-muted-foreground">
                {line.receivedQuantity} / {line.quantity} {line.unit} received
              </div>
            </div>
            {canReceive &&
            order.status !== "received" &&
            order.status !== "cancelled" ? (
              <ReceiveItemForm
                orderId={order._id}
                productId={line.productId}
                remaining={Math.max(0, line.quantity - line.receivedQuantity)}
                unit={line.unit}
              />
            ) : null}
          </div>
        ))}
      </div>
      {order.notes ? (
        <p className="text-sm text-muted-foreground">{order.notes}</p>
      ) : null}
    </article>
  );
}

function ReceiveItemForm({
  orderId,
  productId,
  remaining,
  unit,
}: {
  orderId: Id<"inventoryPurchaseOrders">;
  productId: Id<"inventoryProducts">;
  remaining: number;
  unit: string;
}) {
  const receive = useMutation(api.inventory.receivePurchaseOrder);
  const [amount, setAmount] = useState(String(remaining));
  const [saving, setSaving] = useState(false);
  if (remaining <= 0) {
    return <Badge variant="secondary">Complete</Badge>;
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0 || value > remaining) {
      toast.error(`Enter a quantity from 0.001 to ${remaining}`);
      return;
    }
    setSaving(true);
    try {
      await receive({ orderId, items: [{ productId, quantity: value }] });
      toast.success("Stock received");
    } catch (error) {
      toast.error(errorMessage(error, "Could not receive stock"));
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(event) => void submit(event)}
    >
      <label className="space-y-1 text-xs">
        <span>Receive ({unit})</span>
        <Input
          className="h-8 w-28"
          type="number"
          min="0.001"
          max={remaining}
          step="0.001"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          required
        />
      </label>
      <Button type="submit" size="sm" disabled={saving}>
        Receive
      </Button>
    </form>
  );
}
