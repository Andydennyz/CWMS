import { useAction, useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import PageHeader from "@/components/page-header.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { api } from "@/convex/_generated/api.js";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import {
  BILLING_PAYMENT_METHODS,
  type BillingPaymentMethod,
} from "@/convex/shared/billing.ts";
import { parseMoney } from "@/convex/shared/money.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useMoney } from "@/hooks/use-money.ts";
import { errorMessage } from "@/lib/errors.ts";

type CatalogItem = FunctionReturnType<typeof api.billing.catalog>[number];
type Invoice = FunctionReturnType<typeof api.billing.listInvoices>[number];
type BillingSettings = NonNullable<
  FunctionReturnType<typeof api.billing.settings>
>;
type LineDraft = { item: CatalogItem; quantity: number; discount: string };
type TenderDraft = {
  method: BillingPaymentMethod;
  amount: string;
  reference: string;
  email: string;
};

const METHODS = Object.keys(BILLING_PAYMENT_METHODS) as BillingPaymentMethod[];
const MANUAL_METHODS = METHODS.filter((method) => method !== "paystack");
const DIVISIONS = {
  car_wash: "Car wash",
  carpet_cleaning: "Carpet cleaning",
  general: "General",
} as const;
const KINDS = {
  service: "Service",
  package: "Package",
  product: "Product",
} as const;

function formatStatus(status: string) {
  return status.replaceAll("_", " ");
}

function InvoiceBadge({ invoice }: { invoice: Invoice }) {
  const isOverdue =
    invoice.dueDate !== undefined &&
    invoice.dueDate < new Date().toISOString().slice(0, 10) &&
    invoice.status !== "paid" &&
    invoice.status !== "cancelled";
  return (
    <Badge
      variant={
        isOverdue
          ? "destructive"
          : invoice.status === "paid"
            ? "secondary"
            : "outline"
      }
    >
      {isOverdue ? "overdue" : formatStatus(invoice.status)}
    </Badge>
  );
}

export default function PosPage() {
  const workspace = useWorkspace();
  const { can, branchId, branches, employee } = workspace;
  const activeBranchId =
    branchId ??
    employee.branchId ??
    branches.find((branch) => branch.active)?._id;
  const canAccessBilling = can("pos.view") || can("pos.checkout");
  const settings = useAuthedQuery(
    api.billing.settings,
    canAccessBilling ? {} : "skip",
  );
  const catalog = useAuthedQuery(
    api.billing.catalog,
    activeBranchId && canAccessBilling ? { branchId: activeBranchId } : "skip",
  );
  const [tab, setTab] = useState(can("pos.checkout") ? "checkout" : "invoices");
  const [selectedInvoiceId, setSelectedInvoiceId] =
    useState<Id<"billingInvoices">>();

  if (!can("pos.view") && !can("pos.checkout")) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Sales" title="POS & Billing" />
        <p className="text-sm text-muted-foreground">
          Your role does not have access to POS and billing.
        </p>
      </div>
    );
  }

  if (!activeBranchId) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Sales" title="POS & Billing" />
        <p className="text-sm text-muted-foreground">
          Select an active branch to continue.
        </p>
      </div>
    );
  }

  const tabs = [
    ...(can("pos.checkout") ? [{ value: "checkout", label: "Checkout" }] : []),
    ...(can("pos.view") ? [{ value: "invoices", label: "Invoices" }] : []),
    ...(can("billing.shifts") || can("billing.shifts.approve")
      ? [{ value: "shifts", label: "Cashier shifts" }]
      : []),
    ...(can("billing.catalog")
      ? [{ value: "catalog", label: "Items & packages" }]
      : []),
    ...(can("billing.configure")
      ? [{ value: "settings", label: "Billing settings" }]
      : []),
  ];
  const currentTab = tabs.some((item) => item.value === tab)
    ? tab
    : (tabs[0]?.value ?? "invoices");

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Sales"
        title="POS & Billing"
        description="Fast checkout, invoices, payments and cashier reconciliation."
      />
      {settings === undefined || catalog === undefined ? (
        <div className="rounded-xl border p-6 text-sm text-muted-foreground">
          Loading billing workspace…
        </div>
      ) : (
        <Tabs value={currentTab} onValueChange={setTab}>
          <TabsList className="max-w-full overflow-x-auto">
            {tabs.map((item) => (
              <TabsTrigger key={item.value} value={item.value}>
                {item.label}
              </TabsTrigger>
            ))}
          </TabsList>
          {can("pos.checkout") ? (
            <TabsContent value="checkout" className="pt-4">
              <CheckoutPanel
                branchId={activeBranchId}
                catalog={catalog}
                settings={settings}
                onCreated={(invoiceId) => {
                  setSelectedInvoiceId(invoiceId);
                  setTab("invoices");
                }}
              />
            </TabsContent>
          ) : null}
          {can("pos.view") ? (
            <TabsContent value="invoices" className="space-y-4 pt-4">
              <InvoicesPanel
                branchId={activeBranchId}
                selectedInvoiceId={selectedInvoiceId}
                onSelect={setSelectedInvoiceId}
                settings={settings}
              />
            </TabsContent>
          ) : null}
          {can("billing.shifts") || can("billing.shifts.approve") ? (
            <TabsContent value="shifts" className="pt-4">
              <ShiftPanel branchId={activeBranchId} />
            </TabsContent>
          ) : null}
          {can("billing.catalog") ? (
            <TabsContent value="catalog" className="pt-4">
              <CatalogPanel branchId={activeBranchId} />
            </TabsContent>
          ) : null}
          {can("billing.configure") ? (
            <TabsContent value="settings" className="pt-4">
              <SettingsPanel settings={settings} />
            </TabsContent>
          ) : null}
        </Tabs>
      )}
    </div>
  );
}

function CheckoutPanel({
  branchId,
  catalog,
  settings,
  onCreated,
}: {
  branchId: Id<"branches">;
  catalog: CatalogItem[];
  settings: BillingSettings;
  onCreated: (invoiceId: Id<"billingInvoices">) => void;
}) {
  const createInvoice = useMutation(api.billing.createInvoice);
  const { can } = useWorkspace();
  const money = useMoney();
  const [division, setDivision] = useState<keyof typeof DIVISIONS>("car_wash");
  const [cart, setCart] = useState<LineDraft[]>([]);
  const [tenders, setTenders] = useState<TenderDraft[]>([]);
  const [customerName, setCustomerName] = useState("Walk-in customer");
  const [customerPhone, setCustomerPhone] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [creditReason, setCreditReason] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const addItem = (item: CatalogItem) => {
    setCart((current) => {
      const found = current.find((line) => line.item._id === item._id);
      if (found) {
        return current.map((line) =>
          line.item._id === item._id
            ? { ...line, quantity: line.quantity + 1 }
            : line,
        );
      }
      return [...current, { item, quantity: 1, discount: "0" }];
    });
  };
  const removeItem = (id: Id<"billingCatalog">) =>
    setCart((current) => current.filter((line) => line.item._id !== id));
  const updateLine = (
    id: Id<"billingCatalog">,
    patch: Partial<Pick<LineDraft, "quantity" | "discount">>,
  ) =>
    setCart((current) =>
      current.map((line) =>
        line.item._id === id ? { ...line, ...patch } : line,
      ),
    );

  const pricedLines = cart.map((line) => {
    const discountCents = parseMoney(line.discount) ?? 0;
    const subtotalCents = line.item.priceCents * line.quantity;
    const taxCents = line.item.taxable
      ? Math.round(
          ((subtotalCents - discountCents) * settings.taxRateBps) / 10000,
        )
      : 0;
    return {
      ...line,
      discountCents,
      subtotalCents,
      taxCents,
      totalCents: subtotalCents - discountCents + taxCents,
    };
  });
  const totalCents = pricedLines.reduce(
    (sum, line) => sum + line.totalCents,
    0,
  );
  const tenderCents = tenders.reduce(
    (sum, tender) => sum + (parseMoney(tender.amount) ?? 0),
    0,
  );
  const remainderCents = totalCents - tenderCents;
  const filteredCatalog = catalog.filter(
    (item) => item.division === "general" || item.division === division,
  );

  const submit = async (event?: React.FormEvent, saveAsDraft = false) => {
    event?.preventDefault();
    if (cart.length === 0) return void toast.error("Add at least one item");
    const paystackTenders = tenders.filter(
      (tender) => tender.method === "paystack",
    );
    if (paystackTenders.length > 1) {
      return void toast.error("Add at most one Paystack checkout per invoice");
    }
    if (paystackTenders.some((tender) => !tender.email.trim())) {
      return void toast.error("Enter the customer email for Paystack");
    }
    if (saveAsDraft && paystackTenders.length > 0) {
      return void toast.error(
        "Remove the Paystack tender before saving a draft",
      );
    }
    if (pricedLines.some((line) => parseMoney(line.discount) === null)) {
      return void toast.error("Enter a valid discount amount for each item");
    }
    if (
      pricedLines.some((line) => line.discountCents > 0) &&
      !discountReason.trim()
    ) {
      return void toast.error("Add a reason for the invoice discount");
    }
    if (!saveAsDraft && remainderCents < 0) {
      return void toast.error("Tender exceeds the invoice total");
    }
    if (
      !saveAsDraft &&
      tenders.some((tender) => {
        const amount = parseMoney(tender.amount);
        return amount === null || amount <= 0;
      })
    ) {
      return void toast.error("Every payment amount must be above zero");
    }
    let gatewayPayment: { amountCents: number; email: string } | undefined;
    if (paystackTenders.length > 0) {
      const amountCents = parseMoney(paystackTenders[0].amount);
      if (amountCents === null) {
        return void toast.error("Enter a valid Paystack payment amount");
      }
      gatewayPayment = {
        amountCents,
        email: paystackTenders[0].email,
      };
    }
    const payments: Array<{
      amountCents: number;
      method: BillingPaymentMethod;
      reference: string | undefined;
    }> = [];
    if (!saveAsDraft) {
      for (const tender of tenders.filter((row) => row.method !== "paystack")) {
        const amountCents = parseMoney(tender.amount);
        if (amountCents === null)
          return void toast.error("Enter a valid payment amount");
        payments.push({
          amountCents,
          method: tender.method,
          reference: tender.reference || undefined,
        });
      }
    }
    if (!saveAsDraft && remainderCents > 0 && !creditReason.trim()) {
      return void toast.error("Add a credit reason for the remaining balance");
    }
    setBusy(true);
    try {
      const invoiceId = await createInvoice({
        branchId,
        division,
        customerName,
        customerPhone: customerPhone || undefined,
        items: pricedLines.map((line) => ({
          catalogItemId: line.item._id,
          quantity: line.quantity,
          discountCents: line.discountCents,
        })),
        payments,
        gatewayPayment,
        dueDate: dueDate || undefined,
        creditReason: !saveAsDraft && creditReason ? creditReason : undefined,
        discountReason: discountReason || undefined,
        notes: notes || undefined,
        saveAsDraft,
      });
      toast.success("Invoice created");
      setCart([]);
      setTenders([]);
      setCustomerName("Walk-in customer");
      setCustomerPhone("");
      setDueDate("");
      setCreditReason("");
      setDiscountReason("");
      setNotes("");
      onCreated(invoiceId);
    } catch (error) {
      toast.error(errorMessage(error, "Could not complete checkout"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
      <Card>
        <CardHeader>
          <CardTitle>Quick sale</CardTitle>
          <CardDescription>
            Choose a division, then add services, packages or products.
          </CardDescription>
          <div className="grid grid-cols-3 gap-2 pt-3">
            {Object.entries(DIVISIONS).map(([key, label]) => (
              <Button
                key={key}
                type="button"
                variant={division === key ? "default" : "outline"}
                onClick={() => setDivision(key as keyof typeof DIVISIONS)}
              >
                {label}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {filteredCatalog.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No active catalog items for this division. Add them in Items &
              packages.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {filteredCatalog.map((item) => (
                <button
                  type="button"
                  key={item._id}
                  className="flex min-h-20 flex-col items-start justify-between rounded-lg border p-3 text-left transition hover:border-primary"
                  onClick={() => addItem(item)}
                >
                  <span className="font-medium">{item.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {KINDS[item.kind]} · {money(item.priceCents)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cart & payment</CardTitle>
          <CardDescription>
            Tax: {settings.taxName} at {(settings.taxRateBps / 100).toFixed(2)}
            %.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(event) => void submit(event)} className="space-y-4">
            <div className="space-y-2">
              {pricedLines.map((line) => (
                <div
                  key={line.item._id}
                  className="grid grid-cols-[1fr_4.5rem_6rem_auto] items-center gap-2 rounded-md border p-2"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{line.item.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {money(line.item.priceCents)} each · line{" "}
                      {money(line.totalCents)}
                    </p>
                  </div>
                  <Input
                    aria-label={`${line.item.name} quantity`}
                    type="number"
                    min="1"
                    step="1"
                    value={line.quantity}
                    onChange={(event) =>
                      updateLine(line.item._id, {
                        quantity: Number(event.target.value) || 1,
                      })
                    }
                  />
                  <Input
                    aria-label={`${line.item.name} discount`}
                    inputMode="decimal"
                    value={line.discount}
                    disabled={!can("billing.discount")}
                    onChange={(event) =>
                      updateLine(line.item._id, {
                        discount: event.target.value,
                      })
                    }
                    placeholder="Discount"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => removeItem(line.item._id)}
                  >
                    Remove
                  </Button>
                </div>
              ))}
              {pricedLines.length === 0 ? (
                <p className="rounded-md border border-dashed p-5 text-center text-sm text-muted-foreground">
                  Add an item to start the sale.
                </p>
              ) : null}
              {pricedLines.some((line) => line.discountCents > 0) ? (
                <label className="block space-y-1 text-sm">
                  <span>Reason for discount</span>
                  <Input
                    value={discountReason}
                    onChange={(event) => setDiscountReason(event.target.value)}
                    maxLength={300}
                    disabled={!can("billing.discount")}
                  />
                </label>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span>Customer</span>
                <Input
                  value={customerName}
                  onChange={(event) => setCustomerName(event.target.value)}
                  required
                  maxLength={100}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span>Phone (optional)</span>
                <Input
                  value={customerPhone}
                  onChange={(event) => setCustomerPhone(event.target.value)}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span>Due date</span>
                <Input
                  type="date"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                />
              </label>
            </div>

            <div className="space-y-2 rounded-lg bg-muted/50 p-3">
              <div className="flex justify-between text-sm">
                <span>Subtotal</span>
                <span>
                  {money(
                    pricedLines.reduce(
                      (sum, line) => sum + line.subtotalCents,
                      0,
                    ),
                  )}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span>Discount</span>
                <span>
                  -
                  {money(
                    pricedLines.reduce(
                      (sum, line) => sum + line.discountCents,
                      0,
                    ),
                  )}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span>{settings.taxName}</span>
                <span>
                  {money(
                    pricedLines.reduce((sum, line) => sum + line.taxCents, 0),
                  )}
                </span>
              </div>
              <div className="flex justify-between border-t pt-2 font-semibold">
                <span>Total</span>
                <span>{money(totalCents)}</span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="font-medium">Split / partial payments</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setTenders((current) => [
                      ...current,
                      {
                        method: settings.enabledPaymentMethods[0] ?? "cash",
                        amount: "",
                        reference: "",
                        email: "",
                      },
                    ])
                  }
                >
                  Add tender
                </Button>
              </div>
              {tenders.map((tender, index) => (
                <div
                  key={index}
                  className="grid grid-cols-[1fr_1fr_1.2fr_auto] gap-2"
                >
                  <select
                    aria-label="Payment method"
                    className="h-9 min-w-0 rounded-md border bg-background px-2 text-sm"
                    value={tender.method}
                    onChange={(event) =>
                      setTenders((current) =>
                        current.map((row, i) =>
                          i === index
                            ? {
                                ...row,
                                method: event.target
                                  .value as BillingPaymentMethod,
                              }
                            : row,
                        ),
                      )
                    }
                  >
                    {METHODS.filter((method) =>
                      settings.enabledPaymentMethods.includes(method),
                    ).map((method) => (
                      <option key={method} value={method}>
                        {BILLING_PAYMENT_METHODS[method]}
                      </option>
                    ))}
                  </select>
                  <Input
                    aria-label="Payment amount"
                    inputMode="decimal"
                    placeholder="Amount"
                    value={tender.amount}
                    onChange={(event) =>
                      setTenders((current) =>
                        current.map((row, i) =>
                          i === index
                            ? { ...row, amount: event.target.value }
                            : row,
                        ),
                      )
                    }
                  />
                  <Input
                    aria-label={
                      tender.method === "paystack"
                        ? "Paystack customer email"
                        : "Payment reference"
                    }
                    type={tender.method === "paystack" ? "email" : "text"}
                    placeholder={
                      tender.method === "paystack"
                        ? "Customer email"
                        : tender.method === "mpesa"
                          ? "M-Pesa code"
                          : "Reference (if needed)"
                    }
                    value={
                      tender.method === "paystack"
                        ? tender.email
                        : tender.reference
                    }
                    onChange={(event) =>
                      setTenders((current) =>
                        current.map((row, i) =>
                          i === index
                            ? tender.method === "paystack"
                              ? { ...row, email: event.target.value }
                              : { ...row, reference: event.target.value }
                            : row,
                        ),
                      )
                    }
                    disabled={tender.method === "cash"}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setTenders((current) =>
                        current.filter((_, i) => i !== index),
                      )
                    }
                  >
                    Remove
                  </Button>
                </div>
              ))}
              {tenders.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No tender entered. An outstanding balance needs a credit
                  reason and approval.
                </p>
              ) : null}
              <div className="flex items-center justify-between text-sm">
                <span>Unpaid balance</span>
                <span>{money(Math.max(0, remainderCents))}</span>
              </div>
              {remainderCents > 0 ? (
                <label className="block space-y-1 text-sm">
                  <span>
                    Credit reason{" "}
                    {can("billing.credit")
                      ? "(required)"
                      : "(manager approval required)"}
                  </span>
                  <Input
                    value={creditReason}
                    onChange={(event) => setCreditReason(event.target.value)}
                    maxLength={300}
                    disabled={!can("billing.credit")}
                  />
                </label>
              ) : null}
            </div>
            <label className="block space-y-1 text-sm">
              <span>Invoice notes</span>
              <Textarea
                rows={2}
                maxLength={500}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy || cart.length === 0}
                onClick={() => void submit(undefined, true)}
              >
                Save draft
              </Button>
              <Button disabled={busy || cart.length === 0}>
                {busy ? "Creating invoice…" : "Issue invoice / checkout"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function InvoicesPanel({
  branchId,
  selectedInvoiceId,
  onSelect,
  settings,
}: {
  branchId: Id<"branches">;
  selectedInvoiceId: Id<"billingInvoices"> | undefined;
  onSelect: (id: Id<"billingInvoices"> | undefined) => void;
  settings: BillingSettings;
}) {
  const invoices = useAuthedQuery(api.billing.listInvoices, { branchId });
  const money = useMoney();
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Invoices</CardTitle>
          <CardDescription>
            Issued, partially paid, paid and cancelled sales for this branch.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {invoices === undefined ? (
            <p className="text-sm text-muted-foreground">Loading invoices…</p>
          ) : invoices.length === 0 ? (
            <p className="text-sm text-muted-foreground">No invoices yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="text-muted-foreground">
                  <tr>
                    <th className="p-2">Invoice</th>
                    <th className="p-2">Customer</th>
                    <th className="p-2">Created</th>
                    <th className="p-2">Total</th>
                    <th className="p-2">Balance</th>
                    <th className="p-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((invoice) => (
                    <tr
                      key={invoice._id}
                      className="border-t hover:bg-muted/40"
                    >
                      <td className="p-2">
                        <button
                          className="font-medium text-primary underline-offset-4 hover:underline"
                          onClick={() => onSelect(invoice._id)}
                        >
                          {invoice.number}
                        </button>
                      </td>
                      <td className="p-2">{invoice.customerName}</td>
                      <td className="p-2">
                        {new Date(invoice.createdAt).toLocaleString()}
                      </td>
                      <td className="p-2">{money(invoice.totalCents)}</td>
                      <td className="p-2">
                        {money(
                          invoice.totalCents -
                            invoice.creditedCents -
                            invoice.paidCents +
                            invoice.refundedCents,
                        )}
                      </td>
                      <td className="p-2">
                        <InvoiceBadge invoice={invoice} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
      {selectedInvoiceId ? (
        <InvoiceDetail
          invoiceId={selectedInvoiceId}
          settings={settings}
          onClose={() => onSelect(undefined)}
        />
      ) : null}
    </div>
  );
}

type InvoiceDetailData = NonNullable<
  FunctionReturnType<typeof api.billing.getInvoice>
>;

function InvoiceDetail({
  invoiceId,
  settings,
  onClose,
}: {
  invoiceId: Id<"billingInvoices">;
  settings: BillingSettings;
  onClose: () => void;
}) {
  const invoice = useAuthedQuery(api.billing.getInvoice, { invoiceId });
  const latestStk = useAuthedQuery(api.billing.latestStkRequest, { invoiceId });
  const latestPaystack = useAuthedQuery(api.billing.latestPaystackRequest, {
    invoiceId,
  });
  const { can } = useWorkspace();
  const money = useMoney();
  const printHref = `/invoice/${invoiceId}`;
  if (invoice === undefined)
    return (
      <Card>
        <CardContent className="p-5">Loading invoice…</CardContent>
      </Card>
    );
  if (invoice === null)
    return (
      <Card>
        <CardContent className="p-5">Invoice not found.</CardContent>
      </Card>
    );
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between">
        <div>
          <CardTitle>{invoice.number}</CardTitle>
          <CardDescription>
            {invoice.customerName} · {DIVISIONS[invoice.division]}
          </CardDescription>
        </div>
        <div className="flex gap-2">
          <a
            className="inline-flex h-9 items-center rounded-md border px-3 text-sm"
            href={printHref}
          >
            Print / receipt
          </a>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <InvoiceActions invoice={invoice} />
        {invoice.status === "draft" ? <IssueDraft invoice={invoice} /> : null}
        <InvoiceLines invoice={invoice} />
        {can("pos.checkout") &&
        invoice.balanceCents > 0 &&
        invoice.status !== "draft" &&
        invoice.status !== "cancelled" &&
        settings.enabledPaymentMethods.some(
          (method) => method !== "paystack",
        ) ? (
          <PaymentEntry invoice={invoice} settings={settings} />
        ) : null}
        {can("pos.checkout") &&
        invoice.balanceCents > 0 &&
        invoice.status !== "draft" &&
        invoice.status !== "cancelled" &&
        settings.enabledPaymentMethods.includes("mpesa") ? (
          <StkEntry invoice={invoice} request={latestStk} />
        ) : null}
        {can("pos.checkout") &&
        invoice.balanceCents > 0 &&
        invoice.status !== "cancelled" &&
        (settings.enabledPaymentMethods.includes("paystack") ||
          latestPaystack?.status === "pending" ||
          latestPaystack?.status === "review") ? (
          <PaystackEntry invoice={invoice} request={latestPaystack} />
        ) : null}
        {latestStk ? (
          <p className="rounded-md bg-muted p-3 text-sm">
            M-Pesa STK: <strong>{formatStatus(latestStk.status)}</strong>
            {latestStk.mpesaReceipt ? ` · ${latestStk.mpesaReceipt}` : ""}
            {latestStk.resultDescription
              ? ` · ${latestStk.resultDescription}`
              : ""}
          </p>
        ) : null}
        {can("billing.refund") && invoice.status !== "cancelled" ? (
          <Adjustments invoice={invoice} />
        ) : null}
        {invoice.discountReason ? (
          <p className="text-sm text-muted-foreground">
            Discount reason: {invoice.discountReason}
          </p>
        ) : null}
        {invoice.creditReason ? (
          <p className="text-sm text-muted-foreground">
            Credit reason: {invoice.creditReason}
          </p>
        ) : null}
        {invoice.notes ? (
          <p className="text-sm text-muted-foreground">
            Notes: {invoice.notes}
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2 text-xs text-muted-foreground">
          {invoice.payments.map((payment) => (
            <span key={payment._id} className="rounded border px-2 py-1">
              {BILLING_PAYMENT_METHODS[payment.method]}{" "}
              {payment.reference ?? ""}: {money(payment.amountCents)}
              {payment.refundedCents
                ? ` · refunded ${money(payment.refundedCents)}`
                : ""}
            </span>
          ))}
          {invoice.creditNotes.map((note) => (
            <span key={note._id} className="rounded border px-2 py-1">
              {note.number}: -{money(note.amountCents)}
            </span>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function InvoiceLines({ invoice }: { invoice: InvoiceDetailData }) {
  const money = useMoney();
  return (
    <div className="mb-4 space-y-2">
      {invoice.items.map((line, index) => (
        <div
          key={`${line.name}-${index}`}
          className="flex justify-between gap-3 border-b py-2 text-sm"
        >
          <span>
            {line.quantity} × {line.name}
            {line.discountCents > 0
              ? ` · discount ${money(line.discountCents)}`
              : ""}
          </span>
          <span>{money(line.lineTotalCents)}</span>
        </div>
      ))}
      {invoice.discountReason ? (
        <p className="text-xs text-muted-foreground">
          Discount reason: {invoice.discountReason}
        </p>
      ) : null}
      <div className="flex justify-between text-sm">
        <span>{invoice.taxName} / tax</span>
        <span>
          {money(invoice.subtotalCents - invoice.discountCents)} /{" "}
          {money(invoice.taxCents)}
        </span>
      </div>
      <div className="flex justify-between font-semibold">
        <span>Total · paid · refunded · credited · balance</span>
        <span>
          {money(invoice.totalCents)} · {money(invoice.paidCents)} ·{" "}
          {money(invoice.refundedCents)} · {money(invoice.creditedCents)} ·{" "}
          {money(invoice.balanceCents)}
        </span>
      </div>
    </div>
  );
}

function InvoiceActions({ invoice }: { invoice: InvoiceDetailData }) {
  const cancel = useMutation(api.billing.cancelInvoice);
  const { can } = useWorkspace();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  if (
    !can("billing.refund") ||
    invoice.status === "cancelled" ||
    invoice.paidCents > 0 ||
    invoice.creditedCents > 0
  )
    return null;
  return (
    <form
      className="mb-4 flex flex-col gap-2 sm:flex-row"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!reason.trim())
          return void toast.error("Enter a cancellation reason");
        setBusy(true);
        try {
          await cancel({ invoiceId: invoice._id, reason });
          toast.success("Invoice cancelled");
          setReason("");
        } catch (error) {
          toast.error(errorMessage(error, "Could not cancel invoice"));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Input
        aria-label="Cancellation reason"
        placeholder="Reason to cancel unpaid invoice"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <Button variant="destructive" disabled={busy}>
        Cancel invoice
      </Button>
    </form>
  );
}

function IssueDraft({ invoice }: { invoice: InvoiceDetailData }) {
  const issue = useMutation(api.billing.issueDraft);
  const { can } = useWorkspace();
  const [creditReason, setCreditReason] = useState(invoice.creditReason ?? "");
  const [busy, setBusy] = useState(false);
  if (!can("pos.checkout")) return null;
  return (
    <form
      className="mb-4 flex flex-col gap-2 sm:flex-row"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        try {
          await issue({
            invoiceId: invoice._id,
            creditReason: creditReason || undefined,
          });
          toast.success("Draft invoice issued");
        } catch (error) {
          toast.error(errorMessage(error, "Could not issue draft invoice"));
        } finally {
          setBusy(false);
        }
      }}
    >
      {can("billing.credit") && invoice.balanceCents > 0 ? (
        <Input
          aria-label="Credit reason"
          placeholder="Reason for unpaid balance"
          value={creditReason}
          onChange={(event) => setCreditReason(event.target.value)}
          maxLength={300}
        />
      ) : null}
      <Button disabled={busy}>{busy ? "Issuing…" : "Issue draft"}</Button>
    </form>
  );
}

function PaymentEntry({
  invoice,
  settings,
}: {
  invoice: InvoiceDetailData;
  settings: BillingSettings;
}) {
  const record = useMutation(api.billing.recordInvoicePayment);
  const { can } = useWorkspace();
  const money = useMoney();
  const availableMethods = MANUAL_METHODS.filter((method) =>
    settings.enabledPaymentMethods.includes(method),
  );
  const [method, setMethod] = useState<BillingPaymentMethod>(
    availableMethods[0] ?? "cash",
  );
  const [amount, setAmount] = useState(String(invoice.balanceCents / 100));
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  if (!can("pos.checkout") || availableMethods.length === 0) return null;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const amountCents = parseMoney(amount);
    if (amountCents === null)
      return void toast.error("Enter a valid payment amount");
    setBusy(true);
    try {
      await record({
        invoiceId: invoice._id,
        amountCents,
        method,
        reference: reference || undefined,
      });
      toast.success("Payment recorded");
      setAmount(String(Math.max(0, invoice.balanceCents - amountCents) / 100));
      setReference("");
    } catch (error) {
      toast.error(errorMessage(error, "Could not record payment"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="mb-4 grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_1.3fr_auto]"
    >
      <select
        aria-label="Payment method"
        className="h-9 min-w-0 rounded-md border bg-background px-2 text-sm"
        value={method}
        onChange={(event) =>
          setMethod(event.target.value as BillingPaymentMethod)
        }
      >
        {availableMethods.map((item) => (
          <option key={item} value={item}>
            {BILLING_PAYMENT_METHODS[item]}
          </option>
        ))}
      </select>
      <Input
        aria-label="Amount"
        inputMode="decimal"
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
      />
      <Input
        aria-label="Reference"
        placeholder={method === "mpesa" ? "M-Pesa receipt code" : "Reference"}
        value={reference}
        onChange={(event) => setReference(event.target.value)}
        disabled={method === "cash"}
      />
      <Button disabled={busy || invoice.balanceCents <= 0}>
        Receive {money(parseMoney(amount) ?? 0)}
      </Button>
    </form>
  );
}

function StkEntry({
  invoice,
  request,
}: {
  invoice: InvoiceDetailData;
  request: FunctionReturnType<typeof api.billing.latestStkRequest> | undefined;
}) {
  const create = useAction(api.mpesa.createStkPush);
  const money = useMoney();
  const [phone, setPhone] = useState(invoice.customerPhone ?? "");
  const [amount, setAmount] = useState(String(invoice.balanceCents / 100));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  if (request?.status === "pending") {
    return (
      <p className="mb-4 rounded-md bg-muted p-3 text-sm">
        STK prompt pending. Confirm the customer completed it before closing
        this cashier shift.
      </p>
    );
  }
  return (
    <form
      className="mb-4 grid gap-2 rounded-lg border border-primary/30 p-3 sm:grid-cols-[1fr_1fr_auto]"
      onSubmit={async (event) => {
        event.preventDefault();
        const amountCents = parseMoney(amount);
        if (amountCents === null)
          return void toast.error("Enter a valid whole-shilling amount");
        setBusy(true);
        setMessage("");
        try {
          const result = await create({
            invoiceId: invoice._id,
            amountCents,
            phone,
          });
          setMessage(result.message);
          toast.success("M-Pesa prompt sent");
        } catch (error) {
          toast.error(errorMessage(error, "Could not send M-Pesa prompt"));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Input
        aria-label="Customer M-Pesa phone"
        type="tel"
        placeholder="0712345678"
        value={phone}
        onChange={(event) => setPhone(event.target.value)}
      />
      <Input
        aria-label="STK amount"
        inputMode="decimal"
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
      />
      <Button variant="secondary" disabled={busy}>
        {busy ? "Sending…" : "Send STK Push"}
      </Button>
      <p className="text-xs text-muted-foreground sm:col-span-3">
        Daraja STK requests accept whole shillings. Balance:{" "}
        {money(invoice.balanceCents)}. {message}
      </p>
    </form>
  );
}

function PaystackEntry({
  invoice,
  request,
}: {
  invoice: InvoiceDetailData;
  request:
    FunctionReturnType<typeof api.billing.latestPaystackRequest> | undefined;
}) {
  const start = useMutation(api.billing.startPaystackCheckout);
  const money = useMoney();
  const [email, setEmail] = useState("");
  const [amount, setAmount] = useState(String(invoice.balanceCents / 100));
  const [busy, setBusy] = useState(false);
  if (request?.status === "pending") {
    return (
      <div className="mb-4 space-y-2 rounded-lg border border-primary/30 p-3 text-sm">
        <p>
          Paystack checkout is pending. Confirm its result before closing the
          shift.
        </p>
        {request.authorizationUrl ? (
          <a
            className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-primary-foreground"
            href={request.authorizationUrl}
          >
            Continue to Paystack
          </a>
        ) : (
          <p className="text-muted-foreground">Preparing secure checkout…</p>
        )}
      </div>
    );
  }
  if (request?.status === "review") {
    return (
      <p className="mb-4 rounded-md border border-destructive/40 p-3 text-sm">
        {request.resultDescription ??
          "This Paystack payment needs administrator reconciliation. Do not retry it."}
      </p>
    );
  }
  return (
    <form
      className="mb-4 grid gap-2 rounded-lg border border-primary/30 p-3 sm:grid-cols-[1fr_1fr_auto]"
      onSubmit={async (event) => {
        event.preventDefault();
        const amountCents = parseMoney(amount);
        if (amountCents === null || amountCents <= 0) {
          return void toast.error("Enter a valid Paystack amount");
        }
        if (!email.trim()) return void toast.error("Enter the customer email");
        setBusy(true);
        try {
          await start({ invoiceId: invoice._id, amountCents, email });
          toast.success("Paystack checkout is being prepared");
        } catch (error) {
          toast.error(errorMessage(error, "Could not start Paystack checkout"));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Input
        aria-label="Paystack customer email"
        type="email"
        placeholder="Customer email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        required
      />
      <Input
        aria-label="Paystack amount"
        inputMode="decimal"
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
      />
      <Button disabled={busy || invoice.balanceCents <= 0}>
        {busy ? "Preparing…" : "Pay with Paystack"}
      </Button>
      <p className="text-xs text-muted-foreground sm:col-span-3">
        Secure hosted checkout · balance {money(invoice.balanceCents)}
        {request?.status === "failed" && request.resultDescription
          ? ` · Previous attempt: ${request.resultDescription}`
          : request?.status === "succeeded"
            ? " · Previous Paystack payment verified"
            : ""}
      </p>
    </form>
  );
}

function Adjustments({ invoice }: { invoice: InvoiceDetailData }) {
  const refund = useMutation(api.billing.refundPayment);
  const creditNote = useMutation(api.billing.issueCreditNote);
  const { can } = useWorkspace();
  const money = useMoney();
  const [refundId, setRefundId] = useState<string>("");
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [creditAmount, setCreditAmount] = useState(
    String(Math.max(0, invoice.balanceCents) / 100),
  );
  const [creditReason, setCreditReason] = useState("");
  const [busy, setBusy] = useState(false);
  const availablePayments = invoice.payments.filter(
    (payment) => payment.amountCents > payment.refundedCents,
  );
  const submitRefund = async (event: React.FormEvent) => {
    event.preventDefault();
    const payment = availablePayments.find((row) => row._id === refundId);
    const amountCents = parseMoney(refundAmount);
    if (!payment || amountCents === null || !refundReason.trim()) {
      return void toast.error("Choose a payment, amount and refund reason");
    }
    setBusy(true);
    try {
      await refund({
        paymentId: payment._id,
        amountCents,
        reason: refundReason,
      });
      toast.success("Refund recorded");
      setRefundAmount("");
      setRefundReason("");
    } catch (error) {
      toast.error(errorMessage(error, "Could not record refund"));
    } finally {
      setBusy(false);
    }
  };
  const submitCredit = async (event: React.FormEvent) => {
    event.preventDefault();
    const amountCents = parseMoney(creditAmount);
    if (amountCents === null || !creditReason.trim())
      return void toast.error("Enter an amount and reason");
    setBusy(true);
    try {
      await creditNote({
        invoiceId: invoice._id,
        amountCents,
        reason: creditReason,
      });
      toast.success("Credit note issued");
      setCreditReason("");
    } catch (error) {
      toast.error(errorMessage(error, "Could not issue credit note"));
    } finally {
      setBusy(false);
    }
  };
  if (!can("billing.refund")) return null;
  return (
    <div className="grid gap-3 border-t pt-4 lg:grid-cols-2">
      <form
        className="space-y-2"
        onSubmit={(event) => void submitRefund(event)}
      >
        <p className="font-medium">Refund a payment</p>
        <select
          aria-label="Payment to refund"
          className="h-9 w-full rounded-md border bg-background px-2 text-sm"
          value={refundId}
          onChange={(event) => setRefundId(event.target.value)}
        >
          <option value="">Select original payment</option>
          {availablePayments.map((payment) => (
            <option key={payment._id} value={payment._id}>
              {BILLING_PAYMENT_METHODS[payment.method]} · remaining{" "}
              {money(payment.amountCents - payment.refundedCents)}
            </option>
          ))}
        </select>
        <Input
          aria-label="Refund amount"
          inputMode="decimal"
          placeholder="Refund amount"
          value={refundAmount}
          onChange={(event) => setRefundAmount(event.target.value)}
        />
        <Input
          aria-label="Refund reason"
          placeholder="Reason for refund"
          value={refundReason}
          onChange={(event) => setRefundReason(event.target.value)}
          maxLength={300}
        />
        <Button
          type="submit"
          variant="destructive"
          disabled={busy || availablePayments.length === 0}
        >
          Record refund
        </Button>
      </form>
      <form
        className="space-y-2"
        onSubmit={(event) => void submitCredit(event)}
      >
        <p className="font-medium">Issue credit note</p>
        <Input
          aria-label="Credit note amount"
          inputMode="decimal"
          value={creditAmount}
          onChange={(event) => setCreditAmount(event.target.value)}
        />
        <Input
          aria-label="Credit note reason"
          placeholder="Reason for credit note"
          value={creditReason}
          onChange={(event) => setCreditReason(event.target.value)}
          maxLength={300}
        />
        <Button
          type="submit"
          variant="outline"
          disabled={busy || invoice.balanceCents <= 0}
        >
          Issue credit note
        </Button>
      </form>
    </div>
  );
}

function ShiftPanel({ branchId }: { branchId: Id<"branches"> }) {
  const { can, employee } = useWorkspace();
  const money = useMoney();
  const shift = useAuthedQuery(
    api.billing.myShift,
    can("billing.shifts") ? {} : "skip",
  );
  const queue = useAuthedQuery(
    api.billing.shiftQueue,
    can("billing.shifts.approve") ? { branchId } : "skip",
  );
  const open = useMutation(api.billing.openShift);
  const close = useMutation(api.billing.closeShift);
  const reopen = useMutation(api.billing.reopenRejectedShift);
  const [float, setFloat] = useState("0");
  const [counted, setCounted] = useState("");
  const [closeNote, setCloseNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [approvalNote, setApprovalNote] = useState("");
  const approve = useMutation(api.billing.approveShift);
  const startShift = async (event: React.FormEvent) => {
    event.preventDefault();
    const openingFloatCents = parseMoney(float);
    if (openingFloatCents === null)
      return void toast.error("Enter a valid opening float");
    setBusy(true);
    try {
      await open({ branchId, openingFloatCents });
      toast.success("Cashier shift opened");
    } catch (error) {
      toast.error(errorMessage(error, "Could not open cashier shift"));
    } finally {
      setBusy(false);
    }
  };
  const closeShift = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!shift) return;
    const countedCashCents = parseMoney(counted);
    if (countedCashCents === null)
      return void toast.error("Enter counted cash");
    setBusy(true);
    try {
      await close({
        shiftId: shift._id,
        countedCashCents,
        note: closeNote || undefined,
      });
      toast.success("Reconciliation submitted for manager approval");
      setCounted("");
      setCloseNote("");
    } catch (error) {
      toast.error(errorMessage(error, "Could not close shift"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {can("billing.shifts") ? (
        <Card>
          <CardHeader>
            <CardTitle>My cashier shift</CardTitle>
            <CardDescription>{employee.fullName}</CardDescription>
          </CardHeader>
          <CardContent>
            {shift === undefined ? (
              <p>Loading shift…</p>
            ) : shift?.status === "rejected" ? (
              <div className="space-y-3">
                <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
                  Reconciliation was returned:{" "}
                  {shift.approvalNote ?? "Please review and resubmit."}
                </p>
                <Button
                  disabled={busy}
                  onClick={() =>
                    void reopen({ shiftId: shift._id })
                      .then(() =>
                        toast.success("Shift reopened for reconciliation"),
                      )
                      .catch((error: unknown) =>
                        toast.error(
                          errorMessage(error, "Could not reopen shift"),
                        ),
                      )
                  }
                >
                  Reopen shift
                </Button>
              </div>
            ) : shift ? (
              <form
                className="space-y-3"
                onSubmit={(event) => void closeShift(event)}
              >
                <div className="rounded-md bg-muted p-3 text-sm">
                  <p>Opened {new Date(shift.openedAt).toLocaleString()}</p>
                  <p>Opening float: {money(shift.openingFloatCents)}</p>
                  <p>
                    Cash received: {money(shift.cashReceivedCents)} · cash
                    refunds: {money(shift.cashRefundedCents)}
                  </p>
                  <p>
                    Other tenders net:{" "}
                    {money(
                      shift.nonCashReceivedCents - shift.nonCashRefundedCents,
                    )}
                  </p>
                  <p>
                    Expected drawer:{" "}
                    {money(
                      shift.openingFloatCents +
                        shift.cashReceivedCents -
                        shift.cashRefundedCents,
                    )}
                  </p>
                </div>
                <label className="block space-y-1 text-sm">
                  <span>Cash counted in drawer</span>
                  <Input
                    inputMode="decimal"
                    value={counted}
                    onChange={(event) => setCounted(event.target.value)}
                    required
                  />
                </label>
                <label className="block space-y-1 text-sm">
                  <span>Reconciliation note (required for variance)</span>
                  <Input
                    value={closeNote}
                    onChange={(event) => setCloseNote(event.target.value)}
                    maxLength={300}
                  />
                </label>
                <Button disabled={busy}>
                  Submit for reconciliation approval
                </Button>
              </form>
            ) : (
              <form
                className="space-y-3"
                onSubmit={(event) => void startShift(event)}
              >
                <p className="text-sm text-muted-foreground">
                  Open a till before creating invoices or receiving payments.
                </p>
                <label className="block space-y-1 text-sm">
                  <span>Opening cash float</span>
                  <Input
                    inputMode="decimal"
                    value={float}
                    onChange={(event) => setFloat(event.target.value)}
                  />
                </label>
                <Button disabled={busy}>Open cashier shift</Button>
              </form>
            )}
          </CardContent>
        </Card>
      ) : null}
      {can("billing.shifts.approve") ? (
        <Card>
          <CardHeader>
            <CardTitle>Reconciliation approvals</CardTitle>
            <CardDescription>
              Review cashier cash variance before final approval.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {queue === undefined ? (
              <p>Loading approvals…</p>
            ) : queue.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No shifts awaiting approval.
              </p>
            ) : (
              <div className="space-y-3">
                {queue.map((item) => (
                  <div
                    key={item._id}
                    className="space-y-2 rounded-md border p-3 text-sm"
                  >
                    <p className="font-medium">
                      {item.cashierName} ·{" "}
                      {new Date(item.openedAt).toLocaleDateString()}
                    </p>
                    <p>
                      Expected cash {money(item.expectedCashCents ?? 0)} ·
                      counted {money(item.countedCashCents ?? 0)} · variance{" "}
                      {money(item.cashVarianceCents ?? 0)}
                    </p>
                    {item.closeNote ? (
                      <p className="text-muted-foreground">{item.closeNote}</p>
                    ) : null}
                    <Input
                      aria-label="Approval note"
                      placeholder="Rejection reason if rejecting"
                      value={approvalNote}
                      onChange={(event) => setApprovalNote(event.target.value)}
                    />
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          void approve({
                            shiftId: item._id,
                            decision: "approve",
                            note: approvalNote || undefined,
                          })
                            .then(() => toast.success("Shift approved"))
                            .catch((error: unknown) =>
                              toast.error(
                                errorMessage(error, "Could not approve shift"),
                              ),
                            )
                        }
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy || !approvalNote.trim()}
                        onClick={() =>
                          void approve({
                            shiftId: item._id,
                            decision: "reject",
                            note: approvalNote,
                          })
                            .then(() =>
                              toast.success("Shift returned to cashier"),
                            )
                            .catch((error: unknown) =>
                              toast.error(
                                errorMessage(error, "Could not reject shift"),
                              ),
                            )
                        }
                      >
                        Reject
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function CatalogPanel({ branchId }: { branchId: Id<"branches"> }) {
  const catalog = useAuthedQuery(api.billing.catalogManagement, { branchId });
  const save = useMutation(api.billing.saveCatalogItem);
  const money = useMoney();
  const [editing, setEditing] = useState<CatalogItem>();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<"service" | "package" | "product">(
    "service",
  );
  const [division, setDivision] = useState<keyof typeof DIVISIONS>("car_wash");
  const [price, setPrice] = useState("");
  const [taxable, setTaxable] = useState(true);
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const reset = () => {
    setEditing(undefined);
    setName("");
    setDescription("");
    setKind("service");
    setDivision("car_wash");
    setPrice("");
    setTaxable(true);
    setActive(true);
  };
  const edit = (item: CatalogItem) => {
    setEditing(item);
    setName(item.name);
    setDescription(item.description ?? "");
    setKind(item.kind);
    setDivision(item.division);
    setPrice(String(item.priceCents / 100));
    setTaxable(item.taxable);
    setActive(item.active);
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const priceCents = parseMoney(price);
    if (priceCents === null) return void toast.error("Enter a valid price");
    setBusy(true);
    try {
      await save({
        itemId: editing?._id,
        branchId,
        name,
        description: description || undefined,
        kind,
        division,
        priceCents,
        taxable,
        active,
      });
      toast.success(editing ? "Catalog item updated" : "Catalog item added");
      reset();
    } catch (error) {
      toast.error(errorMessage(error, "Could not save catalog item"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-4 xl:grid-cols-[0.8fr_1.2fr]">
      <Card>
        <CardHeader>
          <CardTitle>
            {editing ? "Edit catalog item" : "Add service, package or product"}
          </CardTitle>
          <CardDescription>
            Prices and taxability are saved as branch catalog settings.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-3" onSubmit={(event) => void submit(event)}>
            <label className="block space-y-1 text-sm">
              <span>Name</span>
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={100}
              />
            </label>
            <label className="block space-y-1 text-sm">
              <span>Description</span>
              <Input
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={300}
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-sm">
                <span>Type</span>
                <select
                  className="h-9 w-full rounded-md border bg-background px-2"
                  value={kind}
                  onChange={(event) =>
                    setKind(event.target.value as typeof kind)
                  }
                >
                  {Object.entries(KINDS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-sm">
                <span>Division</span>
                <select
                  className="h-9 w-full rounded-md border bg-background px-2"
                  value={division}
                  onChange={(event) =>
                    setDivision(event.target.value as keyof typeof DIVISIONS)
                  }
                >
                  {Object.entries(DIVISIONS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-sm">
              <span>Price</span>
              <Input
                inputMode="decimal"
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                required
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={taxable}
                onChange={(event) => setTaxable(event.target.checked)}
              />{" "}
              Taxable
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={active}
                onChange={(event) => setActive(event.target.checked)}
              />{" "}
              Available at checkout
            </label>
            <div className="flex gap-2">
              <Button disabled={busy}>
                {editing ? "Save changes" : "Add catalog item"}
              </Button>
              {editing ? (
                <Button type="button" variant="outline" onClick={reset}>
                  Cancel
                </Button>
              ) : null}
            </div>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Catalog items</CardTitle>
          <CardDescription>
            Tap a catalog item from Checkout to add it to a sale.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {catalog === undefined ? (
            <p className="text-sm text-muted-foreground">Loading catalog…</p>
          ) : catalog.length === 0 ? (
            <p className="text-sm text-muted-foreground">No active items.</p>
          ) : (
            <ul className="divide-y">
              {catalog.map((item) => (
                <li
                  key={item._id}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <span>
                    <strong>{item.name}</strong>
                    <span className="block text-xs text-muted-foreground">
                      {DIVISIONS[item.division]} · {KINDS[item.kind]} ·{" "}
                      {item.taxable ? "taxable" : "not taxable"} ·{" "}
                      {item.active ? "available" : "inactive"}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="font-mono">{money(item.priceCents)}</span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => edit(item)}
                    >
                      Edit
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function SettingsPanel({ settings }: { settings: BillingSettings }) {
  const save = useMutation(api.billing.saveSettings);
  const [taxName, setTaxName] = useState(settings.taxName);
  const [taxPercent, setTaxPercent] = useState(
    String(settings.taxRateBps / 100),
  );
  const [invoicePrefix, setInvoicePrefix] = useState(settings.invoicePrefix);
  const [receiptFooter, setReceiptFooter] = useState(settings.receiptFooter);
  const [logoUrl, setLogoUrl] = useState(settings.logoUrl ?? "");
  const [methods, setMethods] = useState<BillingPaymentMethod[]>(
    settings.enabledPaymentMethods,
  );
  const [busy, setBusy] = useState(false);
  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle>Billing settings</CardTitle>
        <CardDescription>
          Settings apply to new invoices and printable receipts. Existing
          invoices keep their saved totals.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            const rate = Number(taxPercent);
            if (!Number.isFinite(rate) || rate < 0 || rate > 100)
              return void toast.error("Tax must be between 0 and 100 percent");
            setBusy(true);
            try {
              await save({
                taxName,
                taxRateBps: Math.round(rate * 100),
                invoicePrefix,
                receiptFooter,
                logoUrl: logoUrl || undefined,
                enabledPaymentMethods: methods,
              });
              toast.success("Billing settings saved");
            } catch (error) {
              toast.error(
                errorMessage(error, "Could not save billing settings"),
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span>Tax label</span>
              <Input
                value={taxName}
                onChange={(event) => setTaxName(event.target.value)}
                required
                maxLength={40}
              />
            </label>
            <label className="space-y-1 text-sm">
              <span>Tax rate (%)</span>
              <Input
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={taxPercent}
                onChange={(event) => setTaxPercent(event.target.value)}
              />
            </label>
            <label className="space-y-1 text-sm">
              <span>Invoice number prefix</span>
              <Input
                value={invoicePrefix}
                onChange={(event) => setInvoicePrefix(event.target.value)}
                maxLength={8}
                required
              />
            </label>
            <label className="space-y-1 text-sm">
              <span>Logo URL (HTTPS)</span>
              <Input
                type="url"
                value={logoUrl}
                onChange={(event) => setLogoUrl(event.target.value)}
                placeholder="https://…"
              />
            </label>
          </div>
          <label className="block space-y-1 text-sm">
            <span>Receipt footer</span>
            <Textarea
              rows={2}
              value={receiptFooter}
              onChange={(event) => setReceiptFooter(event.target.value)}
              maxLength={240}
            />
          </label>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">
              Enabled payment methods
            </legend>
            <div className="flex flex-wrap gap-4">
              {METHODS.map((method) => (
                <label key={method} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={methods.includes(method)}
                    onChange={(event) =>
                      setMethods((current) =>
                        event.target.checked
                          ? [...current, method]
                          : current.filter((item) => item !== method),
                      )
                    }
                  />
                  {BILLING_PAYMENT_METHODS[method]}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="rounded-md bg-muted p-3 text-xs text-muted-foreground">
            For live STK Push, configure MPESA_ENVIRONMENT, MPESA_CONSUMER_KEY,
            MPESA_CONSUMER_SECRET, MPESA_SHORTCODE, MPESA_PASSKEY,
            MPESA_CALLBACK_URL and MPESA_CALLBACK_SECRET as Convex environment
            variables. Credentials are not stored in the browser or billing
            settings.
          </div>
          <div className="rounded-md bg-muted p-3 text-xs text-muted-foreground">
            Paystack uses hosted checkout. Configure PAYSTACK_SECRET_KEY,
            PAYSTACK_RETURN_URL and PAYSTACK_WEBHOOK_SECRET in Convex, then set
            the webhook URL to
            https://&lt;your-deployment&gt;.convex.site/paystack/webhook in
            Paystack. Keep gateway credentials out of browser variables.
          </div>
          <Button disabled={busy}>
            {busy ? "Saving…" : "Save billing settings"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
