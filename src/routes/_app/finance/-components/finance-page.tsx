import { useMutation } from "convex/react";
import {
  createElement,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Check,
  ClipboardCheck,
  FilePlus2,
  ReceiptText,
  Wallet,
} from "lucide-react";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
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
import { businessDay, rangeLength } from "@/convex/shared/time.ts";
import { parseMoney } from "@/convex/shared/money.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useMoney } from "@/hooks/use-money.ts";
import { errorMessage } from "@/lib/errors.ts";

type FinanceWorkspace = FunctionReturnType<typeof api.finance.workspace>;
type Bill = FinanceWorkspace["bills"][number];
type Receivable = FinanceWorkspace["receivables"][number];
type LedgerEntry = FinanceWorkspace["ledger"][number];

const today = businessDay(new Date());
const firstOfMonth = `${today.slice(0, 7)}-01`;
const PAYMENT_METHODS = ["cash", "mpesa", "bank", "card"] as const;
const BILL_CATEGORIES = [
  "Rent",
  "Utilities",
  "Supplies",
  "Payroll",
  "Transport",
  "Maintenance",
  "Marketing",
  "Other",
];
const TABS = [
  { value: "overview", label: "Overview", icon: Wallet },
  { value: "expenses", label: "Expenses & approvals", icon: ClipboardCheck },
  { value: "ledger", label: "Ledger", icon: ReceiptText },
  { value: "balances", label: "Receivables & payables", icon: Banknote },
  { value: "reports", label: "P&L and cash flow", icon: ArrowDownLeft },
  { value: "reconciliation", label: "Reconciliation", icon: Check },
] as const;

function statusLabel(status: string) {
  return status.replaceAll("_", " ");
}

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="font-medium">{label}</span>
      {children}
    </label>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <Field label={label}>
      <select
        className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

function BillForm({
  branchId,
  workspace,
  onClose,
}: {
  branchId: Id<"branches">;
  workspace: FinanceWorkspace;
  onClose: () => void;
}) {
  const save = useMutation(api.finance.saveBill);
  const [kind, setKind] = useState<"expense" | "supplier_bill">("expense");
  const [category, setCategory] = useState("Supplies");
  const [description, setDescription] = useState("");
  const [payeeName, setPayeeName] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [purchaseOrderId, setPurchaseOrderId] = useState("");
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [saving, setSaving] = useState(false);

  const supplier = workspace.suppliers.find((item) => item._id === supplierId);
  const purchaseOrder = workspace.purchaseOrders.find(
    (item) => item._id === purchaseOrderId,
  );
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const amountCents = parseMoney(amount);
    if (amountCents === null || amountCents <= 0) {
      toast.error("Enter a valid amount greater than zero");
      return;
    }
    if (kind === "supplier_bill" && !supplierId) {
      toast.error("Choose a supplier");
      return;
    }
    setSaving(true);
    try {
      await save({
        branchId,
        kind,
        category,
        description,
        payeeName: supplier?.name ?? payeeName,
        supplierId: supplier?._id,
        purchaseOrderId: purchaseOrder?._id,
        supplierInvoiceNumber,
        amountCents,
        dueDate: dueDate || undefined,
      });
      toast.success("Submitted for approval");
      onClose();
    } catch (error) {
      toast.error(errorMessage(error, "Could not submit the expense"));
    } finally {
      setSaving(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <SelectField
        label="Record type"
        value={kind}
        onChange={(value) => {
          if (value === "expense" || value === "supplier_bill") {
            setKind(value);
          }
        }}
        options={[
          { value: "expense", label: "Expense" },
          { value: "supplier_bill", label: "Supplier bill" },
        ]}
      />
      {kind === "supplier_bill" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Supplier"
            value={supplierId}
            onChange={(value) => {
              setSupplierId(value);
              setPurchaseOrderId("");
            }}
            options={[
              { value: "", label: "Choose supplier" },
              ...workspace.suppliers.map((item) => ({
                value: item._id,
                label: item.name,
              })),
            ]}
          />
          <SelectField
            label="Link purchase order (optional)"
            value={purchaseOrderId}
            onChange={setPurchaseOrderId}
            options={[
              { value: "", label: "No purchase order" },
              ...workspace.purchaseOrders
                .filter((order) => order.supplierId === supplierId)
                .map((order) => ({
                  value: order._id,
                  label: `${order.number} · ${statusLabel(order.status)}`,
                })),
            ]}
          />
        </div>
      ) : (
        <Field label="Payee">
          <Input
            value={payeeName}
            onChange={(event) => setPayeeName(event.target.value)}
            placeholder="Person or business paid"
            required
          />
        </Field>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Category"
          value={category}
          onChange={setCategory}
          options={BILL_CATEGORIES.map((item) => ({
            value: item,
            label: item,
          }))}
        />
        <Field label="Amount">
          <Input
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0.00"
            required
          />
        </Field>
      </div>
      <Field label="Description">
        <Input
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="What is this expense for?"
          required
        />
      </Field>
      {kind === "supplier_bill" ? (
        <Field label="Supplier invoice number (optional)">
          <Input
            value={supplierInvoiceNumber}
            onChange={(event) => setSupplierInvoiceNumber(event.target.value)}
          />
        </Field>
      ) : null}
      <Field label="Due date (optional)">
        <Input
          type="date"
          value={dueDate}
          onChange={(event) => setDueDate(event.target.value)}
        />
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          Submit for approval
        </Button>
      </DialogFooter>
    </form>
  );
}

function PaymentForm({
  balanceCents,
  onSubmit,
  onClose,
}: {
  balanceCents: number;
  onSubmit: (data: {
    amountCents: number;
    method: (typeof PAYMENT_METHODS)[number];
    reference?: string;
  }) => Promise<boolean>;
  onClose: () => void;
}) {
  const money = useMoney();
  const [amount, setAmount] = useState(String(balanceCents / 100));
  const [method, setMethod] = useState<(typeof PAYMENT_METHODS)[number]>("cash");
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const amountCents = parseMoney(amount);
    if (!amountCents || amountCents > balanceCents) {
      toast.error(`Enter an amount up to ${money(balanceCents)}`);
      return;
    }
    if (method !== "cash" && !reference.trim()) {
      toast.error("Enter the payment reference");
      return;
    }
    setSaving(true);
    try {
      const saved = await onSubmit({
        amountCents,
        method,
        reference: reference.trim() || undefined,
      });
      if (saved) onClose();
    } finally {
      setSaving(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Remaining balance: <strong>{money(balanceCents)}</strong>
      </p>
      <Field label="Payment amount">
        <Input
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          required
        />
      </Field>
      <SelectField
        label="Payment method"
        value={method}
        onChange={(value) => {
          const selected = PAYMENT_METHODS.find((item) => item === value);
          if (selected) setMethod(selected);
        }}
        options={PAYMENT_METHODS.map((item) => ({
          value: item,
          label: item.toUpperCase(),
        }))}
      />
      {method !== "cash" ? (
        <Field label="Payment reference">
          <Input
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            required
          />
        </Field>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          Record payment
        </Button>
      </DialogFooter>
    </form>
  );
}

function BillRow({
  bill,
  workspace,
  canApprove,
  canTransact,
  currentEmployeeId,
  onPay,
}: {
  bill: Bill;
  workspace: FinanceWorkspace;
  canApprove: boolean;
  canTransact: boolean;
  currentEmployeeId: Id<"employees">;
  onPay: (bill: Bill) => void;
}) {
  const money = useMoney();
  const decide = useMutation(api.finance.decideBill);
  const [busy, setBusy] = useState(false);
  const isPending = bill.status === "pending_approval";
  const ownSubmission = bill.createdByEmployeeId === currentEmployeeId;
  const decideBill = async (decision: "approve" | "reject") => {
    const note =
      decision === "reject"
        ? window.prompt("Why are you rejecting this submission?")?.trim()
        : undefined;
    if (decision === "reject" && !note) return;
    setBusy(true);
    try {
      await decide({ billId: bill._id, decision, note });
      toast.success(decision === "approve" ? "Approved" : "Rejected");
    } catch (error) {
      toast.error(errorMessage(error, "Could not update approval"));
    } finally {
      setBusy(false);
    }
  };
  const supplierName = workspace.suppliers.find(
    (supplier) => supplier._id === bill.supplierId,
  )?.name;
  return (
    <div className="grid gap-3 border-b py-4 last:border-b-0 md:grid-cols-[1fr_auto] md:items-center">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <strong>{bill.number}</strong>
          <Badge variant={isPending ? "outline" : "secondary"}>
            {statusLabel(bill.status)}
          </Badge>
          <span className="text-sm text-muted-foreground">
            {bill.category} · {bill.kind === "supplier_bill" ? "Supplier bill" : "Expense"}
          </span>
        </div>
        <p className="text-sm">{bill.description}</p>
        <p className="text-xs text-muted-foreground">
          {supplierName ?? bill.payeeName} · submitted by {bill.createdByName}
          {bill.dueDate ? ` · due ${bill.dueDate}` : ""}
          {bill.approvalNote ? ` · ${bill.approvalNote}` : ""}
          {bill.rejectionReason ? ` · ${bill.rejectionReason}` : ""}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 md:justify-end">
        <span className="mr-2 text-sm font-semibold">
          {money(bill.amountCents)}
          {bill.paidCents > 0 ? (
            <span className="ml-1 font-normal text-muted-foreground">
              ({money(bill.amountCents - bill.paidCents)} due)
            </span>
          ) : null}
        </span>
        {isPending && canApprove && !ownSubmission ? (
          <>
            <Button
              size="sm"
              onClick={() => void decideBill("approve")}
              disabled={busy}
            >
              Approve
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void decideBill("reject")}
              disabled={busy}
            >
              Reject
            </Button>
          </>
        ) : null}
        {isPending && canApprove && ownSubmission ? (
          <span className="text-xs text-muted-foreground">
            Requires a different approver
          </span>
        ) : null}
        {(bill.status === "approved" || bill.status === "partially_paid") &&
        canTransact ? (
          <Button size="sm" variant="outline" onClick={() => onPay(bill)}>
            Record payment
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  description,
  icon,
}: {
  label: string;
  value: string;
  description: string;
  icon: typeof Wallet;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-3">
          <CardDescription>{label}</CardDescription>
          {createElement(icon, { className: "size-4 text-muted-foreground" })}
        </div>
        <CardTitle className="text-2xl">{value}</CardTitle>
      </CardHeader>
      <CardContent className="pt-0 text-xs text-muted-foreground">
        {description}
      </CardContent>
    </Card>
  );
}

export default function FinancePage() {
  const { can, branchId, branches, employee } = useWorkspace();
  const activeBranchId =
    branchId ??
    employee.branchId ??
    branches.find((branch) => branch.active)?._id;
  const money = useMoney();
  const [tab, setTab] = useState("overview");
  const [from, setFrom] = useState(firstOfMonth);
  const [to, setTo] = useState(today);
  const [billDialogOpen, setBillDialogOpen] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<Bill | Receivable>();
  const [paymentKind, setPaymentKind] = useState<"bill" | "carpet">("bill");
  const [selectedReconciliation, setSelectedReconciliation] = useState("");
  const [varianceNote, setVarianceNote] = useState("");
  const [reconDialogOpen, setReconDialogOpen] = useState(false);
  const validDateRange =
    from <= to && rangeLength(from, to) <= 366;

  const workspace = useAuthedQuery(
    api.finance.workspace,
    activeBranchId && can("finance.view") && validDateRange
      ? { branchId: activeBranchId, from, to }
      : "skip",
  );
  const payBill = useMutation(api.finance.payBill);
  const recordCarpetPayment = useMutation(api.finance.recordCarpetPayment);
  const createReconciliation = useMutation(api.finance.createReconciliation);
  const matchLedgerEntry = useMutation(api.finance.matchLedgerEntry);
  const unmatchLedgerEntry = useMutation(api.finance.unmatchLedgerEntry);
  const completeReconciliation = useMutation(
    api.finance.completeReconciliation,
  );
  const approveShift = useMutation(api.billing.approveShift);

  if (!can("finance.view")) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Accounting" title="Finance" />
        <p className="text-sm text-muted-foreground">
          Your role does not have access to Finance.
        </p>
      </div>
    );
  }
  if (!activeBranchId) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Accounting" title="Finance" />
        <p className="text-sm text-muted-foreground">
          Add or select an active branch to continue.
        </p>
      </div>
    );
  }
  if (!validDateRange) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Accounting" title="Finance" />
        <p className="text-sm text-destructive">
          Choose a valid date range of one year or less.
        </p>
      </div>
    );
  }
  if (!workspace) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Accounting" title="Finance" />
        <div className="rounded-xl border p-6 text-sm text-muted-foreground">
          Loading financial workspace…
        </div>
      </div>
    );
  }

  const openReconciliation =
    workspace.reconciliations.find(
      (item) =>
        item._id === selectedReconciliation && item.status === "open",
    ) ??
    workspace.reconciliations.find((item) => item.status === "open");
  const updatePaymentTarget = async (data: {
    amountCents: number;
    method: (typeof PAYMENT_METHODS)[number];
    reference?: string;
  }) => {
    if (!paymentTarget) return false;
    try {
      if (paymentKind === "bill" && !("balanceCents" in paymentTarget)) {
        await payBill({
          billId: paymentTarget._id,
          ...data,
        });
      } else if (
        paymentKind === "carpet" &&
        "balanceCents" in paymentTarget &&
        paymentTarget.kind === "carpet_order"
      ) {
        await recordCarpetPayment({
          orderId: paymentTarget.id,
          ...data,
        });
      } else {
        return false;
      }
      toast.success("Payment recorded");
      return true;
    } catch (error) {
      toast.error(errorMessage(error, "Could not record payment"));
      return false;
    }
  };
  const beginPayment = (
    target: Bill | Receivable,
    kind: "bill" | "carpet",
  ) => {
    setPaymentKind(kind);
    setPaymentTarget(target);
  };
  const approveCashierShift = async (
    shiftId: Id<"cashierShifts">,
    decision: "approve" | "reject",
  ) => {
    try {
      const note =
        decision === "reject"
          ? window.prompt("Why are you rejecting this cashier closeout?")?.trim()
          : undefined;
      if (decision === "reject" && !note) return;
      await approveShift({ shiftId, decision, note });
      toast.success(decision === "approve" ? "Shift approved" : "Shift rejected");
    } catch (error) {
      toast.error(errorMessage(error, "Could not update cashier closeout"));
    }
  };
  const createRecon = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const openingBalanceCents = parseMoney(
      String(formData.get("openingBalance") ?? ""),
    );
    const closingBalanceCents = parseMoney(
      String(formData.get("closingBalance") ?? ""),
    );
    if (openingBalanceCents === null || closingBalanceCents === null) {
      toast.error("Enter valid opening and closing balances");
      return;
    }
    try {
      const statementStart = String(formData.get("statementStart") ?? "");
      const statementEnd = String(formData.get("statementEnd") ?? "");
      const reconciliationId = await createReconciliation({
        branchId: activeBranchId,
        accountName: String(formData.get("accountName") ?? ""),
        statementStart,
        statementEnd,
        openingBalanceCents,
        closingBalanceCents,
      });
      setSelectedReconciliation(reconciliationId);
      setFrom(statementStart);
      setTo(statementEnd);
      setReconDialogOpen(false);
      toast.success("Bank reconciliation created");
    } catch (error) {
      toast.error(errorMessage(error, "Could not create reconciliation"));
    }
  };
  const completeRecon = async () => {
    if (!openReconciliation) return;
    try {
      const result = await completeReconciliation({
        reconciliationId: openReconciliation._id,
        varianceNote: varianceNote || undefined,
      });
      toast.success(
        result.varianceCents === 0 && result.unmatchedCount === 0
          ? "Reconciliation completed with no variance"
          : `Reconciliation completed with ${result.unmatchedCount} unmatched entries and variance noted`,
      );
      setVarianceNote("");
    } catch (error) {
      toast.error(errorMessage(error, "Could not complete reconciliation"));
    }
  };
  const toggleMatch = async (item: LedgerEntry) => {
    if (!openReconciliation) return;
    try {
      await matchLedgerEntry({
        reconciliationId: openReconciliation._id,
        source: item.source,
      });
      toast.success("Ledger entry matched");
    } catch (error) {
      toast.error(errorMessage(error, "Could not match ledger entry"));
    }
  };
  const removeMatch = async (
    matchId: Id<"financeReconciliationMatches">,
  ) => {
    try {
      await unmatchLedgerEntry({ matchId });
      toast.success("Ledger entry unmatched");
    } catch (error) {
      toast.error(errorMessage(error, "Could not unmatch ledger entry"));
    }
  };

  const receivableTotal = workspace.receivables.reduce(
    (sum, item) => sum + item.balanceCents,
    0,
  );
  const payableTotal = workspace.payables.reduce(
    (sum, item) => sum + item.balanceCents,
    0,
  );
  const pendingBills = workspace.bills.filter(
    (bill) => bill.status === "pending_approval",
  );
  const tabs = TABS.filter((item) => {
    if (item.value === "expenses") {
      return can("finance.manage") || can("finance.approve") || can("finance.transact");
    }
    if (item.value === "reconciliation") return can("finance.reconcile");
    return true;
  });
  const currentTab = tabs.some((item) => item.value === tab)
    ? tab
    : (tabs[0]?.value ?? "overview");

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={workspace.branch.name}
        title="Finance"
        description="Cash-basis accounting for expenses, receipts, outstanding balances and bank reconciliation."
      />
      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <Field label="From">
          <Input
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
          />
        </Field>
        <Field label="To">
          <Input
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
        </Field>
        <p className="pb-2 text-xs text-muted-foreground">
          Reports use payments recorded in this period, not invoice dates.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Net profit"
          value={money(workspace.summary.netProfitCents)}
          description="Cash income less refunds and paid expenses"
          icon={Wallet}
        />
        <StatCard
          label="Cash inflow"
          value={money(workspace.summary.cashInCents)}
          description="POS, car wash and carpet receipts"
          icon={ArrowDownLeft}
        />
        <StatCard
          label="Cash outflow"
          value={money(workspace.summary.cashOutCents)}
          description="Refunds and recorded bill payments"
          icon={ArrowUpRight}
        />
        <StatCard
          label="Open balances"
          value={money(receivableTotal + payableTotal)}
          description={`${money(receivableTotal)} receivable · ${money(payableTotal)} payable`}
          icon={Banknote}
        />
      </div>
      {workspace.ledgerTruncated ? (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-800 dark:text-amber-300">
          This date range contains more than the ledger display limit. Narrow the
          range to view a complete ledger and reports.
        </p>
      ) : null}
      {workspace.balanceListsTruncated ? (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-800 dark:text-amber-300">
          One or more open-balance lists reached the 500-record display limit.
          Review older records in their source modules.
        </p>
      ) : null}
      <Tabs value={currentTab} onValueChange={setTab}>
        <div className="overflow-x-auto pb-1">
          <TabsList>
            {tabs.map((item) => (
              <TabsTrigger key={item.value} value={item.value}>
                {createElement(item.icon)}
                {item.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="overview" className="space-y-4 pt-3">
          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Awaiting approval</CardTitle>
                <CardDescription>
                  Expenses and supplier bills must be approved by someone other
                  than the submitter.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {pendingBills.length ? (
                  pendingBills.slice(0, 5).map((bill) => (
                    <BillRow
                      key={bill._id}
                      bill={bill}
                      workspace={workspace}
                      canApprove={can("finance.approve")}
                      canTransact={can("finance.transact")}
                      currentEmployeeId={employee._id}
                      onPay={(target) => beginPayment(target, "bill")}
                    />
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No expenses or bills are waiting for approval.
                  </p>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Outstanding balances</CardTitle>
                <CardDescription>
                  Receivables combine POS invoices, car-wash jobs and carpet
                  orders.
                </CardDescription>
              </CardHeader>
              <CardContent className="gap-0">
                <div className="flex items-center justify-between border-b py-3 text-sm">
                  <span>Customer receivables</span>
                  <strong>{money(receivableTotal)}</strong>
                </div>
                <div className="flex items-center justify-between border-b py-3 text-sm">
                  <span>Approved payables</span>
                  <strong>{money(payableTotal)}</strong>
                </div>
                <div className="flex items-center justify-between py-3 text-sm">
                  <span>Cash flow this period</span>
                  <strong>{money(workspace.summary.netCashFlowCents)}</strong>
                </div>
              </CardContent>
            </Card>
          </div>
          {workspace.cashierShifts.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Cashier closeouts</CardTitle>
                <CardDescription>
                  Existing POS shift closeouts awaiting your review.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {workspace.cashierShifts.map((shift) => (
                  <div
                    key={shift._id}
                    className="flex flex-wrap items-center justify-between gap-3 border-b py-3 last:border-b-0"
                  >
                    <div className="text-sm">
                      <strong>{shift.cashierName}</strong>
                      <p className="text-xs text-muted-foreground">
                        Expected {money(shift.expectedCashCents ?? 0)} cash ·
                        counted {money(shift.countedCashCents ?? 0)}
                        {shift.cashVarianceCents !== undefined
                          ? ` · variance ${money(shift.cashVarianceCents)}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        onClick={() =>
                          void approveCashierShift(shift._id, "approve")
                        }
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          void approveCashierShift(shift._id, "reject")
                        }
                      >
                        Reject
                      </Button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>

        <TabsContent value="expenses" className="space-y-4 pt-3">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <div>
                <CardTitle>Expenses and supplier bills</CardTitle>
                <CardDescription>
                  Submit, approve and record partial or final payments.
                </CardDescription>
              </div>
              {can("finance.manage") ? (
                <Button onClick={() => setBillDialogOpen(true)}>
                  <FilePlus2 /> New expense
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="gap-0">
              {workspace.bills.length ? (
                workspace.bills.map((bill) => (
                  <BillRow
                    key={bill._id}
                    bill={bill}
                    workspace={workspace}
                    canApprove={can("finance.approve")}
                    canTransact={can("finance.transact")}
                    currentEmployeeId={employee._id}
                    onPay={(target) => beginPayment(target, "bill")}
                  />
                ))
              ) : (
                <p className="text-sm text-muted-foreground">
                  No expenses or supplier bills have been submitted.
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="ledger" className="pt-3">
          <Card>
            <CardHeader>
              <CardTitle>Financial ledger</CardTitle>
              <CardDescription>
                Posted cash movements for the selected period. Entries link to
                source records and are not edited here.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <LedgerTable
                entries={workspace.ledger}
                money={money}
                matchedSourceKeys={workspace.matchedSourceKeys}
                reconciliationOpen={false}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="balances" className="space-y-4 pt-3">
          <Card>
            <CardHeader>
              <CardTitle>Receivables</CardTitle>
              <CardDescription>
                Open POS invoices, car-wash balances and carpet orders.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ReceivablesTable
                items={workspace.receivables}
                money={money}
                canTransact={can("finance.transact")}
                onCarpetPayment={(item) => beginPayment(item, "carpet")}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Payables</CardTitle>
              <CardDescription>
                Approved expenses and supplier bills still to be paid.
              </CardDescription>
            </CardHeader>
            <CardContent className="gap-0">
              {workspace.payables.length ? (
                workspace.payables.map((bill) => (
                  <BillRow
                    key={bill._id}
                    bill={bill}
                    workspace={workspace}
                    canApprove={false}
                    canTransact={can("finance.transact")}
                    currentEmployeeId={employee._id}
                    onPay={(target) => beginPayment(target, "bill")}
                  />
                ))
              ) : (
                <p className="text-sm text-muted-foreground">
                  No outstanding approved payables.
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="reports" className="space-y-4 pt-3">
          <Card>
            <CardHeader>
              <CardTitle>Profit and loss · cash basis</CardTitle>
              <CardDescription>
                Income, refunds and expenses are recognized when money is
                received or paid.
              </CardDescription>
            </CardHeader>
            <CardContent className="gap-0">
              <ReportLine label="Gross cash income" value={money(workspace.summary.grossIncomeCents)} />
              <ReportLine label="Refunds and reversals" value={`− ${money(workspace.summary.refundsCents)}`} />
              {workspace.summary.revenueByCategory.map((row) => (
                <ReportLine
                  key={row.category}
                  label={`  ${row.category} income`}
                  value={money(row.cents)}
                  subtle
                />
              ))}
              <ReportLine label="Paid expenses" value={`− ${money(workspace.summary.expenseCents)}`} />
              {workspace.summary.expenseByCategory.map((row) => (
                <ReportLine
                  key={row.category}
                  label={`  ${row.category}`}
                  value={money(row.cents)}
                  subtle
                />
              ))}
              <ReportLine
                label="Net profit"
                value={money(workspace.summary.netProfitCents)}
                strong
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Cash flow</CardTitle>
              <CardDescription>
                Total received {money(workspace.summary.cashInCents)} · total
                paid {money(workspace.summary.cashOutCents)} · net{" "}
                {money(workspace.summary.netCashFlowCents)}
              </CardDescription>
            </CardHeader>
            <CardContent className="gap-0">
              {workspace.summary.dailyCashFlow.length ? (
                workspace.summary.dailyCashFlow.map((row) => (
                  <div
                    key={row.day}
                    className="grid grid-cols-[1fr_auto_auto] gap-4 border-b py-3 text-sm last:border-b-0"
                  >
                    <span>{row.day}</span>
                    <span className="text-emerald-700 dark:text-emerald-400">
                      + {money(row.inflowCents)}
                    </span>
                    <span className="text-muted-foreground">
                      − {money(row.outflowCents)}
                    </span>
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">
                  No posted cash movements for this period.
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="reconciliation" className="space-y-4 pt-3">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <div>
                <CardTitle>Manual bank reconciliation</CardTitle>
                <CardDescription>
                  Enter statement balances, then match ledger movements to the
                  statement period.
                </CardDescription>
              </div>
              <Button onClick={() => setReconDialogOpen(true)}>
                Start reconciliation
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {workspace.reconciliations.length ? (
                <SelectField
                  label="Reconciliation"
                  value={openReconciliation?._id ?? ""}
                  onChange={(value) => {
                    setSelectedReconciliation(value);
                    const selected = workspace.reconciliations.find(
                      (item) => item._id === value,
                    );
                    if (selected) {
                      setFrom(selected.statementStart);
                      setTo(selected.statementEnd);
                    }
                  }}
                  options={workspace.reconciliations.map((item) => ({
                    value: item._id,
                    label: `${item.accountName} · ${item.statementStart}–${item.statementEnd} · ${statusLabel(item.status)}`,
                  }))}
                />
              ) : (
                <p className="text-sm text-muted-foreground">
                  No reconciliations started for this branch.
                </p>
              )}
              {workspace.matchesTruncated ? (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  The match history reached its display limit. Open a narrower
                  reconciliation period to see the relevant entries.
                </p>
              ) : null}
              {workspace.reconciliations.some(
                (item) => item.status === "completed",
              ) ? (
                <div className="space-y-2 border-t pt-4">
                  <p className="text-sm font-medium">Recently completed</p>
                  {workspace.reconciliations
                    .filter((item) => item.status === "completed")
                    .slice(0, 5)
                    .map((item) => (
                      <div
                        key={item._id}
                        className="flex flex-wrap items-center justify-between gap-2 text-sm"
                      >
                        <span>
                          {item.accountName} · {item.statementStart}–{item.statementEnd}
                        </span>
                        <span className="text-muted-foreground">
                          {item.unmatchedCount ?? 0} unmatched · variance{" "}
                          {money(item.varianceCents ?? 0)}
                        </span>
                      </div>
                    ))}
                </div>
              ) : null}
              {openReconciliation ? (
                <div className="space-y-3 rounded-lg border p-4">
                  <div className="grid gap-3 text-sm sm:grid-cols-3">
                    <div>
                      <p className="text-muted-foreground">Opening balance</p>
                      <strong>{money(openReconciliation.openingBalanceCents)}</strong>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Statement closing</p>
                      <strong>{money(openReconciliation.closingBalanceCents)}</strong>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Calculated balance</p>
                      <strong>{money(openReconciliation.calculatedBalanceCents)}</strong>
                    </div>
                  </div>
                  <p className="text-sm">
                    {openReconciliation.matchCount} entries matched · difference{" "}
                    <strong>
                      {money(openReconciliation.differenceCents)}
                    </strong>
                  </p>
                  <Field label="Variance explanation (required if not balanced)">
                    <Textarea
                      value={varianceNote}
                      onChange={(event) => setVarianceNote(event.target.value)}
                      placeholder="Explain any remaining unmatched statement amount"
                    />
                  </Field>
                  <Button onClick={() => void completeRecon()}>
                    Complete reconciliation
                  </Button>
                </div>
              ) : null}
              <LedgerTable
                entries={workspace.ledger}
                money={money}
                matchedSourceKeys={workspace.matchedSourceKeys}
                matchedEntries={workspace.matchedEntries}
                reconciliationId={openReconciliation?._id}
                onMatch={
                  openReconciliation
                    ? (item) => void toggleMatch(item)
                    : undefined
                }
                onUnmatch={(id) => void removeMatch(id)}
                reconciliationOpen={Boolean(openReconciliation)}
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={billDialogOpen} onOpenChange={setBillDialogOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Submit expense or supplier bill</DialogTitle>
            <DialogDescription>
              All submissions require a different authorized approver before
              payment.
            </DialogDescription>
          </DialogHeader>
          <BillForm
            branchId={activeBranchId}
            workspace={workspace}
            onClose={() => setBillDialogOpen(false)}
          />
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(paymentTarget)}
        onOpenChange={(open) => {
          if (!open) setPaymentTarget(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {paymentKind === "carpet" ? "Record carpet receipt" : "Record bill payment"}
            </DialogTitle>
            <DialogDescription>
              {paymentTarget && !("balanceCents" in paymentTarget)
                ? `${paymentTarget.number} · ${paymentTarget.description}`
                : paymentTarget
                  ? `${paymentTarget.number} · ${paymentTarget.customerName}`
                  : ""}
            </DialogDescription>
          </DialogHeader>
          {paymentTarget ? (
            <PaymentForm
              balanceCents={
                "balanceCents" in paymentTarget
                  ? paymentTarget.balanceCents
                  : paymentTarget.amountCents - paymentTarget.paidCents
              }
              onSubmit={updatePaymentTarget}
              onClose={() => setPaymentTarget(undefined)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
      <Dialog open={reconDialogOpen} onOpenChange={setReconDialogOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Start bank reconciliation</DialogTitle>
            <DialogDescription>
              Enter the opening and closing balances from the bank statement.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(event) => void createRecon(event)} className="space-y-4">
            <Field label="Bank account">
              <Input name="accountName" placeholder="e.g. Main bank account" required />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Statement start">
                <Input name="statementStart" type="date" defaultValue={from} required />
              </Field>
              <Field label="Statement end">
                <Input name="statementEnd" type="date" defaultValue={to} required />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Opening balance">
                <Input name="openingBalance" inputMode="decimal" placeholder="0.00" required />
              </Field>
              <Field label="Closing balance">
                <Input name="closingBalance" inputMode="decimal" placeholder="0.00" required />
              </Field>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setReconDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit">Create reconciliation</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function LedgerTable({
  entries,
  money,
  matchedSourceKeys,
  matchedEntries = [],
  reconciliationId,
  onMatch,
  onUnmatch,
  reconciliationOpen,
}: {
  entries: LedgerEntry[];
  money: (cents: number) => string;
  matchedSourceKeys: string[];
  matchedEntries?: FinanceWorkspace["matchedEntries"];
  reconciliationId?: Id<"financeReconciliations">;
  onMatch?: (entry: LedgerEntry) => void;
  onUnmatch?: (id: Id<"financeReconciliationMatches">) => void;
  reconciliationOpen: boolean;
}) {
  if (!entries.length) {
    return (
      <p className="py-3 text-sm text-muted-foreground">
        No ledger transactions in this date range.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="py-2 pr-3 font-medium">Date</th>
            <th className="py-2 pr-3 font-medium">Description</th>
            <th className="py-2 pr-3 font-medium">Category</th>
            <th className="py-2 pr-3 font-medium">Method</th>
            <th className="py-2 pr-3 text-right font-medium">Amount</th>
            {onMatch ? <th className="py-2 pl-3 text-right font-medium">Match</th> : null}
          </tr>
        </thead>
        <tbody>
          {entries.map((item) => {
            const matched = matchedSourceKeys.includes(item.sourceKey);
            const currentMatch = matchedEntries.find(
              (match) =>
                match.sourceKey === item.sourceKey &&
                match.reconciliationId === reconciliationId,
            );
            return (
              <tr key={item.key} className="border-b last:border-b-0">
                <td className="py-3 pr-3 text-muted-foreground">
                  {businessDay(new Date(item.at))}
                </td>
                <td className="max-w-72 py-3 pr-3">
                  <p className="truncate">{item.description}</p>
                  <p className="text-xs text-muted-foreground">
                    {item.employeeName}
                  </p>
                </td>
                <td className="py-3 pr-3">{item.category}</td>
                <td className="py-3 pr-3 uppercase">{item.method}</td>
                <td
                  className={`py-3 pr-3 text-right font-medium ${
                    item.direction === "inflow"
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-rose-700 dark:text-rose-400"
                  }`}
                >
                  {item.direction === "inflow" ? "+" : "−"} {money(item.amountCents)}
                </td>
                {onMatch ? (
                  <td className="py-3 pl-3 text-right">
                    {currentMatch && onUnmatch ? (
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => onUnmatch(currentMatch.id)}
                      >
                        Unmatch
                      </Button>
                    ) : matched ? (
                      <Badge variant="secondary">Matched</Badge>
                    ) : reconciliationOpen ? (
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => onMatch(item)}
                      >
                        Match
                      </Button>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        Select open reconciliation
                      </span>
                    )}
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ReceivablesTable({
  items,
  money,
  canTransact,
  onCarpetPayment,
}: {
  items: Receivable[];
  money: (cents: number) => string;
  canTransact: boolean;
  onCarpetPayment: (item: Receivable) => void;
}) {
  if (!items.length) {
    return (
      <p className="text-sm text-muted-foreground">
        No customer balances are outstanding.
      </p>
    );
  }
  return (
    <div className="space-y-1">
      {items.map((item) => (
        <div
          key={`${item.kind}:${item.id}`}
          className="grid gap-2 border-b py-3 last:border-b-0 md:grid-cols-[1fr_auto_auto] md:items-center"
        >
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <strong>{item.number}</strong>
              <Badge variant="outline">{statusLabel(item.kind)}</Badge>
              <span className="text-sm">{item.customerName}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Due {item.dueDate} · paid {money(item.paidCents)} of{" "}
              {money(item.amountCents)}
            </p>
          </div>
          <strong>{money(item.balanceCents)}</strong>
          {item.kind === "carpet_order" && canTransact ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onCarpetPayment(item)}
            >
              Record receipt
            </Button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function ReportLine({
  label,
  value,
  strong = false,
  subtle = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
  subtle?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-3 border-b py-3 last:border-b-0 ${
        strong ? "text-base font-semibold" : "text-sm"
      } ${subtle ? "text-muted-foreground" : ""}`}
    >
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
