import { createFileRoute, Link } from "@tanstack/react-router";
import {
  useConvexAuth,
  useMutation,
  usePaginatedQuery,
  useQuery,
} from "convex/react";
import {
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Plus,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import GateScreen from "@/components/app/gate-screen.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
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
import { Skeleton } from "@/components/ui/skeleton.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.js";
import { useAuth } from "@/hooks/use-auth.ts";

export const Route = createFileRoute("/platform-admin")({
  head: () => ({
    meta: [
      { title: "Platform Admin" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: PlatformAdminPage,
});

const ADMIN_EMAILS = new Set([
  "andywesonga@gmail.com",
  "andywesonga43@gmail.com",
]);

const inputClass =
  "h-10 rounded-xl border-white/10 bg-white/[0.04] text-sm placeholder:text-muted-foreground/70";

function PlatformAdminPage() {
  const { user } = useAuth();
  const { isAuthenticated, isLoading } = useConvexAuth();
  const email = user?.email?.trim().toLowerCase();
  const isAllowedEmail = !!email && ADMIN_EMAILS.has(email);
  const adminSession = useQuery(
    api.platformAdmin.getSession,
    isAuthenticated && isAllowedEmail ? {} : "skip",
  );
  const [statusFilter, setStatusFilter] = useState<
    "all" | "active" | "suspended"
  >("all");
  const [selectedWorkspaceId, setSelectedWorkspaceId] =
    useState<Id<"workspaces"> | null>(null);
  const workspacePage = usePaginatedQuery(
    api.platformAdmin.listWorkspaces,
    isAuthenticated && isAllowedEmail
      ? { status: statusFilter === "all" ? undefined : statusFilter }
      : "skip",
    { initialNumItems: 20 },
  );

  if (isLoading) {
    return <Skeleton className="m-6 h-[80vh]" />;
  }
  if (!user || !isAuthenticated) {
    return (
      <GateScreen
        title="Platform admin sign-in"
        description="Sign in with one of the verified platform-owner accounts to continue."
      >
        <SignInButton className="w-full" />
      </GateScreen>
    );
  }
  if (!isAllowedEmail) {
    return (
      <GateScreen
        title="Access restricted"
        description="This area is only available to the verified platform-owner accounts."
      >
        <p className="text-xs text-muted-foreground">{user.email}</p>
      </GateScreen>
    );
  }
  if (
    adminSession === undefined ||
    workspacePage.status === "LoadingFirstPage"
  ) {
    return <Skeleton className="m-6 h-[80vh]" />;
  }

  return (
    <AdminConsole
      workspacePage={workspacePage}
      statusFilter={statusFilter}
      setStatusFilter={setStatusFilter}
      selectedWorkspaceId={selectedWorkspaceId}
      setSelectedWorkspaceId={setSelectedWorkspaceId}
    />
  );
}

function AdminConsole({
  workspacePage,
  statusFilter,
  setStatusFilter,
  selectedWorkspaceId,
  setSelectedWorkspaceId,
}: {
  workspacePage: ReturnType<
    typeof usePaginatedQuery<typeof api.platformAdmin.listWorkspaces>
  >;
  statusFilter: "all" | "active" | "suspended";
  setStatusFilter: (status: "all" | "active" | "suspended") => void;
  selectedWorkspaceId: Id<"workspaces"> | null;
  setSelectedWorkspaceId: (id: Id<"workspaces"> | null) => void;
}) {
  const { results, status, loadMore } = workspacePage;
  const [createOpen, setCreateOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [statusReason, setStatusReason] = useState("");
  const [extensionOpen, setExtensionOpen] = useState(false);
  const [extensionDays, setExtensionDays] = useState("30");
  const [extensionReason, setExtensionReason] = useState("");
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentNote, setPaymentNote] = useState("");
  const [form, setForm] = useState({
    name: "",
    ownerName: "",
    ownerEmail: "",
    branchName: "Main branch",
    branchCode: "MAIN",
    currency: "KES",
  });
  const createWorkspace = useMutation(api.platformAdmin.createWorkspace);
  const setWorkspaceStatus = useMutation(api.platformAdmin.setWorkspaceStatus);
  const extendSubscription = useMutation(
    api.platformAdmin.extendWorkspaceSubscription,
  );
  const confirmPayment = useMutation(api.platformAdmin.confirmWorkspacePayment);
  const isolationAudit = useQuery(
    api.platformAdmin.getTenantIsolationAudit,
    {},
  );
  const selectedWorkspace = useQuery(
    api.platformAdmin.getWorkspace,
    selectedWorkspaceId ? { workspaceId: selectedWorkspaceId } : "skip",
  );
  const workspaceSummary = useQuery(
    api.platformAdmin.getWorkspaceSummary,
    selectedWorkspaceId ? { workspaceId: selectedWorkspaceId } : "skip",
  );
  const customers = usePaginatedQuery(
    api.platformAdmin.listWorkspaceCustomers,
    selectedWorkspaceId ? { workspaceId: selectedWorkspaceId } : "skip",
    { initialNumItems: 10 },
  );
  const employees = usePaginatedQuery(
    api.platformAdmin.listWorkspaceEmployees,
    selectedWorkspaceId ? { workspaceId: selectedWorkspaceId } : "skip",
    { initialNumItems: 10 },
  );
  const audit = usePaginatedQuery(
    api.platformAdmin.listAuditLog,
    selectedWorkspaceId ? { workspaceId: selectedWorkspaceId } : "skip",
    { initialNumItems: 5 },
  );

  async function submitWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const workspaceId = await createWorkspace({
        ...form,
      });
      setSelectedWorkspaceId(workspaceId);
      setCreateOpen(false);
      setForm({
        name: "",
        ownerName: "",
        ownerEmail: "",
        branchName: "Main branch",
        branchCode: "MAIN",
        currency: "KES",
      });
      toast.success("Workspace created and owner invitation prepared.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not create workspace.",
      );
    }
  }

  async function changeWorkspaceStatus() {
    if (!selectedWorkspace || !selectedWorkspaceId) return;
    const nextStatus =
      selectedWorkspace.status === "active" ? "suspended" : "active";
    try {
      await setWorkspaceStatus({
        workspaceId: selectedWorkspaceId,
        status: nextStatus,
        reason: statusReason,
      });
      setStatusOpen(false);
      setStatusReason("");
      toast.success(
        nextStatus === "suspended"
          ? "Workspace suspended. Its data has been preserved."
          : "Workspace restored.",
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not update workspace.",
      );
    }
  }

  async function submitExtension() {
    if (!selectedWorkspaceId) return;
    try {
      const result = await extendSubscription({
        workspaceId: selectedWorkspaceId,
        days: Number(extensionDays),
        reason: extensionReason,
      });
      setExtensionOpen(false);
      setExtensionReason("");
      toast.success(
        `Workspace access extended through ${formatTimestamp(result.paidUntilAt)}.`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not extend workspace access.",
      );
    }
  }

  async function submitPaymentConfirmation() {
    if (!selectedWorkspaceId) return;
    try {
      const result = await confirmPayment({
        workspaceId: selectedWorkspaceId,
        amountCents: 40_000,
        reference: paymentReference,
        note: paymentNote,
      });
      setPaymentOpen(false);
      setPaymentReference("");
      setPaymentNote("");
      toast.success(
        `Payment confirmed. Access is valid through ${formatTimestamp(result.paidUntilAt)}.`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not confirm payment.",
      );
    }
  }

  return (
    <main className="min-h-screen bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-primary/10 via-background to-background">
      <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
        <header className="flex flex-col gap-5 border-b border-border/70 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
              <ShieldCheck className="size-3.5" />
              Owner control plane
            </div>
            <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">
              Platform administration
            </h1>
            <p className="max-w-2xl text-sm text-muted-foreground">
              Manage tenant lifecycle, staff and customer visibility, and tenant
              isolation health from the Convex authorization boundary.
            </p>
          </div>
          <Button onClick={() => setCreateOpen(true)} className="gap-2">
            <Plus />
            Create workspace
          </Button>
        </header>

        {isolationAudit ? (
          <Card className="border-white/10 bg-card/80">
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  {isolationAudit.status === "healthy" ? (
                    <CheckCircle2 className="size-5 text-emerald-400" />
                  ) : (
                    <CircleAlert className="size-5 text-amber-400" />
                  )}
                  <div>
                    <p className="text-sm font-medium">
                      Tenant isolation audit
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {isolationAudit.status === "migration-required"
                        ? "Legacy tenant data exists, but no workspace has been initialized."
                        : `${isolationAudit.workspaceCount} workspaces checked · ${isolationAudit.issues.length} issue${isolationAudit.issues.length === 1 ? "" : "s"} found`}
                    </p>
                  </div>
                </div>
                <Badge
                  variant={
                    isolationAudit.status === "healthy"
                      ? "secondary"
                      : "destructive"
                  }
                >
                  {isolationAudit.status}
                </Badge>
              </div>
              {isolationAudit.status === "migration-required" ? (
                <p className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-muted-foreground">
                  Run{" "}
                  <code className="font-mono text-foreground">
                    migrations:migrateInitialWorkspaceCore
                  </code>{" "}
                  against this deployment, repeating it until it returns{" "}
                  <code className="font-mono text-foreground">
                    complete: true
                  </code>
                  . This initializes the legacy workspace and assigns its
                  existing records; this is a migration state, not a confirmed
                  cross-tenant leak.
                  {isolationAudit.legacyTables.length > 0 ? (
                    <span className="mt-1 block">
                      Legacy records detected in:{" "}
                      {isolationAudit.legacyTables.join(", ")}.
                    </span>
                  ) : null}
                </p>
              ) : null}
              {isolationAudit.issues.slice(0, 5).map((issue) => (
                <p
                  key={`${issue.table}-${issue.recordId}`}
                  className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs"
                >
                  <span className="font-medium">{issue.table}</span>:{" "}
                  {issue.issue}
                </p>
              ))}
            </CardContent>
          </Card>
        ) : (
          <Skeleton className="h-16" />
        )}

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(380px,0.85fr)]">
          <Card className="border-white/10 bg-card/80 backdrop-blur">
            <CardHeader className="gap-4 border-b border-border/60 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Building2 className="size-4 text-primary" />
                  Workspaces
                </CardTitle>
                <CardDescription className="mt-1">
                  Tenant status and business profile.
                </CardDescription>
              </div>
              <label className="relative block w-full sm:w-44">
                <span className="sr-only">Filter workspaces by status</span>
                <select
                  value={statusFilter}
                  onChange={(event) =>
                    setStatusFilter(
                      event.target.value as "all" | "active" | "suspended",
                    )
                  }
                  className="h-9 w-full appearance-none rounded-lg border border-border bg-background px-3 pr-9 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="all">All workspaces</option>
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                </select>
                <ChevronDown className="pointer-events-none absolute top-2.5 right-3 size-4 text-muted-foreground" />
              </label>
            </CardHeader>
            <CardContent className="p-0">
              {results.length === 0 ? (
                <div className="grid min-h-56 place-items-center px-6 text-center">
                  <div className="space-y-2">
                    <Building2 className="mx-auto size-8 text-muted-foreground/60" />
                    <p className="font-medium">No workspaces yet</p>
                    <p className="text-sm text-muted-foreground">
                      Create the first tenant workspace to begin.
                    </p>
                  </div>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Workspace</TableHead>
                      <TableHead>Owner</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Created</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {results.map((workspace) => (
                      <TableRow
                        key={workspace._id}
                        data-state={
                          selectedWorkspaceId === workspace._id
                            ? "selected"
                            : undefined
                        }
                        className="cursor-pointer"
                        onClick={() => setSelectedWorkspaceId(workspace._id)}
                      >
                        <TableCell>
                          <div className="min-w-36">
                            <p className="font-medium">
                              {workspace.business?.name ?? workspace.name}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {workspace.slug}
                            </p>
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {workspace.ownerEmail ?? "No owner invite"}
                        </TableCell>
                        <TableCell>
                          <WorkspaceStatus status={workspace.status} />
                        </TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground">
                          {formatDate(workspace.createdAt)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              {status === "CanLoadMore" ? (
                <div className="border-t border-border/60 p-4 text-center">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => loadMore(20)}
                  >
                    Load more workspaces
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <WorkspaceDetails
            workspace={selectedWorkspace}
            summary={workspaceSummary}
            isLoading={!!selectedWorkspaceId && selectedWorkspace === undefined}
            customers={customers}
            employees={employees}
            audit={audit}
            onStatusClick={() => {
              setStatusReason("");
              setStatusOpen(true);
            }}
            onExtendClick={() => {
              setExtensionDays("30");
              setExtensionReason("");
              setExtensionOpen(true);
            }}
            onPaymentClick={() => {
              setPaymentReference("");
              setPaymentNote("");
              setPaymentOpen(true);
            }}
          />
        </div>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Create tenant workspace</DialogTitle>
            <DialogDescription>
              This creates the business, first branch, tenant roles and a
              verified-email owner invitation. Workspace data is retained if the
              tenant is later suspended.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => void submitWorkspace(event)}
            className="space-y-4"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Workspace / business name">
                <Input
                  className={inputClass}
                  required
                  maxLength={100}
                  value={form.name}
                  onChange={(event) =>
                    setForm({ ...form, name: event.target.value })
                  }
                  placeholder="Sparkle Car Wash"
                />
              </Field>
              <Field label="Owner name">
                <Input
                  className={inputClass}
                  required
                  maxLength={100}
                  value={form.ownerName}
                  onChange={(event) =>
                    setForm({ ...form, ownerName: event.target.value })
                  }
                  placeholder="Workspace owner"
                />
              </Field>
              <Field label="Owner email (invitation)">
                <Input
                  className={inputClass}
                  type="email"
                  required
                  maxLength={254}
                  value={form.ownerEmail}
                  onChange={(event) =>
                    setForm({ ...form, ownerEmail: event.target.value })
                  }
                  placeholder="owner@example.com"
                />
              </Field>
              <Field label="Business currency">
                <select
                  value={form.currency}
                  onChange={(event) =>
                    setForm({ ...form, currency: event.target.value })
                  }
                  className="h-10 rounded-xl border border-input bg-background px-3 text-sm"
                >
                  <option value="KES">KES — Kenyan Shilling</option>
                  <option value="USD">USD — US Dollar</option>
                  <option value="UGX">UGX — Ugandan Shilling</option>
                  <option value="TZS">TZS — Tanzanian Shilling</option>
                  <option value="EUR">EUR — Euro</option>
                  <option value="GBP">GBP — Pound Sterling</option>
                  <option value="RWF">RWF — Rwandan Franc</option>
                </select>
              </Field>
              <Field label="First branch name">
                <Input
                  className={inputClass}
                  required
                  maxLength={100}
                  value={form.branchName}
                  onChange={(event) =>
                    setForm({ ...form, branchName: event.target.value })
                  }
                />
              </Field>
              <Field label="Branch code">
                <Input
                  className={inputClass}
                  required
                  maxLength={8}
                  value={form.branchCode}
                  onChange={(event) =>
                    setForm({ ...form, branchCode: event.target.value })
                  }
                />
              </Field>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" className="gap-2">
                <Plus />
                Create workspace
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={statusOpen} onOpenChange={setStatusOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {selectedWorkspace?.status === "active"
                ? "Suspend workspace?"
                : "Restore workspace?"}
            </DialogTitle>
            <DialogDescription>
              {selectedWorkspace?.status === "active"
                ? "Staff access will stop immediately. Tenant records are preserved and can be restored later."
                : "Restoring re-enables staff access for this workspace."}
            </DialogDescription>
          </DialogHeader>
          {selectedWorkspace?.status === "active" ? (
            <Field label="Reason for suspension">
              <Input
                className={inputClass}
                required
                maxLength={300}
                value={statusReason}
                onChange={(event) => setStatusReason(event.target.value)}
                placeholder="Reason shown in the platform audit log"
              />
            </Field>
          ) : (
            <Field label="Restoration note (optional)">
              <Input
                className={inputClass}
                maxLength={300}
                value={statusReason}
                onChange={(event) => setStatusReason(event.target.value)}
                placeholder="Optional note"
              />
            </Field>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setStatusOpen(false)}>
              Cancel
            </Button>
            <Button
              variant={
                selectedWorkspace?.status === "active"
                  ? "destructive"
                  : "default"
              }
              disabled={
                !selectedWorkspace ||
                (selectedWorkspace.status === "active" && !statusReason.trim())
              }
              onClick={() => void changeWorkspaceStatus()}
            >
              {selectedWorkspace?.status === "active" ? "Suspend" : "Restore"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={extensionOpen} onOpenChange={setExtensionOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Extend workspace access</DialogTitle>
            <DialogDescription>
              Add time from the later of today or the current expiry. Manually
              suspended workspaces remain suspended.
            </DialogDescription>
          </DialogHeader>
          <Field label="Days to add (1–365)">
            <Input
              className={inputClass}
              type="number"
              min={1}
              max={365}
              step={1}
              required
              value={extensionDays}
              onChange={(event) => setExtensionDays(event.target.value)}
            />
          </Field>
          <Field label="Audit note (optional)">
            <Input
              className={inputClass}
              maxLength={300}
              value={extensionReason}
              onChange={(event) => setExtensionReason(event.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setExtensionOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={
                !Number.isInteger(Number(extensionDays)) ||
                Number(extensionDays) < 1 ||
                Number(extensionDays) > 365
              }
              onClick={() => void submitExtension()}
            >
              Extend access
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={paymentOpen} onOpenChange={setPaymentOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm KSh 400 payment</DialogTitle>
            <DialogDescription>
              Record a payment you verified outside the M-Pesa checkout flow.
              Confirmation activates the workspace for 30 days.
            </DialogDescription>
          </DialogHeader>
          <Field label="Payment / M-Pesa reference">
            <Input
              className={inputClass}
              required
              maxLength={30}
              value={paymentReference}
              onChange={(event) => setPaymentReference(event.target.value)}
            />
          </Field>
          <Field label="Confirmation note (optional)">
            <Input
              className={inputClass}
              maxLength={300}
              value={paymentNote}
              onChange={(event) => setPaymentNote(event.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPaymentOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!paymentReference.trim()}
              onClick={() => void submitPaymentConfirmation()}
            >
              Confirm and activate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}

function WorkspaceDetails({
  workspace,
  summary,
  isLoading,
  customers,
  employees,
  audit,
  onStatusClick,
  onExtendClick,
  onPaymentClick,
}: {
  workspace:
    | NonNullable<
        ReturnType<typeof useQuery<typeof api.platformAdmin.getWorkspace>>
      >
    | null
    | undefined;
  summary:
    | NonNullable<
        ReturnType<
          typeof useQuery<typeof api.platformAdmin.getWorkspaceSummary>
        >
      >
    | null
    | undefined;
  isLoading: boolean;
  customers: ReturnType<
    typeof usePaginatedQuery<typeof api.platformAdmin.listWorkspaceCustomers>
  >;
  employees: ReturnType<
    typeof usePaginatedQuery<typeof api.platformAdmin.listWorkspaceEmployees>
  >;
  audit: ReturnType<
    typeof usePaginatedQuery<typeof api.platformAdmin.listAuditLog>
  >;
  onStatusClick: () => void;
  onExtendClick: () => void;
  onPaymentClick: () => void;
}) {
  if (isLoading) return <Skeleton className="h-[34rem]" />;
  if (!workspace) {
    return (
      <Card className="grid min-h-80 place-items-center border-dashed bg-card/40">
        <div className="space-y-2 px-6 text-center">
          <Building2 className="mx-auto size-8 text-muted-foreground/60" />
          <p className="font-medium">Select a workspace</p>
          <p className="text-sm text-muted-foreground">
            Tenant profile, customer records and platform actions will appear
            here.
          </p>
        </div>
      </Card>
    );
  }
  return (
    <div className="space-y-5">
      <Card className="border-white/10 bg-card/80">
        <CardHeader className="flex-row items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <CardTitle className="truncate">{workspace.name}</CardTitle>
            <CardDescription className="break-all">
              {workspace.ownerEmail ?? "No owner invitation"}
            </CardDescription>
          </div>
          <WorkspaceStatus status={workspace.status} />
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <Info label="Created" value={formatDate(workspace.createdAt)} />
            <Info
              label="Currency"
              value={workspace.business?.currency ?? "—"}
            />
            <Info label="Branches" value={String(workspace.branches.length)} />
            <Info label="Slug" value={workspace.slug} />
            <Info
              label="Subscription"
              value={workspace.subscriptionStatus ?? "not initialized"}
            />
            <Info
              label={workspace.paidUntilAt ? "Paid through" : "Trial ends"}
              value={formatTimestamp(
                workspace.paidUntilAt ?? workspace.trialEndsAt,
              )}
            />
          </div>
          {summary ? (
            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              <Info label="Employees" value={String(summary.employees)} />
              <Info
                label="Active staff"
                value={String(summary.activeEmployees)}
              />
              <Info label="Customers" value={String(summary.customers)} />
              <Info label="Wash jobs" value={String(summary.washJobs)} />
              <Info
                label="Carpet orders"
                value={String(summary.carpetOrders)}
              />
              <Info label="Audit rows" value={String(summary.auditLogs)} />
            </div>
          ) : (
            <Skeleton className="h-24" />
          )}
          <div className="rounded-xl border border-border/70 bg-background/50 p-3">
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Branches
            </p>
            <div className="flex flex-wrap gap-2">
              {workspace.branches.map((branch) => (
                <Badge key={branch._id} variant="outline">
                  {branch.name} · {branch.code}
                </Badge>
              ))}
            </div>
          </div>
          <Button
            render={<Link to="/overview" />}
            nativeButton={false}
            className="w-full"
          >
            Open workspace
            <ArrowUpRight />
          </Button>
          <Button
            variant={workspace.status === "active" ? "destructive" : "default"}
            className="w-full"
            onClick={onStatusClick}
          >
            {workspace.status === "active"
              ? "Suspend workspace"
              : "Restore workspace"}
          </Button>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button variant="secondary" onClick={onExtendClick}>
              Extend expiry
            </Button>
            <Button variant="secondary" onClick={onPaymentClick}>
              Confirm KSh 400
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="border-white/10 bg-card/80">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="size-4 text-primary" />
            Tenant staff
          </CardTitle>
          <CardDescription className="mt-1">
            Read-only employee, role and branch visibility.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {employees.status === "LoadingFirstPage" ? (
            <Skeleton className="h-28" />
          ) : employees.results.length === 0 ? (
            <p className="py-5 text-center text-sm text-muted-foreground">
              No staff records in this workspace.
            </p>
          ) : (
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {employees.results.map((employee) => (
                <div
                  key={employee._id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-background/40 p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {employee.fullName}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {employee.role?.name ?? "Role unavailable"}
                      {employee.branch ? ` · ${employee.branch.name}` : ""}
                    </p>
                  </div>
                  <Badge
                    variant={
                      employee.status === "active" ? "secondary" : "destructive"
                    }
                  >
                    {employee.status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
          {employees.status === "CanLoadMore" ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => employees.loadMore(10)}
            >
              Load more staff
            </Button>
          ) : null}
        </CardContent>
      </Card>

      <Card className="border-white/10 bg-card/80">
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="size-4 text-primary" />
              Tenant customers
            </CardTitle>
            <CardDescription className="mt-1">
              Read-only CRM view across this workspace.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {customers.status === "LoadingFirstPage" ? (
            <Skeleton className="h-28" />
          ) : customers.results.length === 0 ? (
            <p className="py-5 text-center text-sm text-muted-foreground">
              No customer records in this workspace.
            </p>
          ) : (
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {customers.results.map((customer) => (
                <div
                  key={customer._id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-background/40 p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {customer.fullName}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {customer.phone}
                    </p>
                  </div>
                  <Badge
                    variant={
                      customer.status === "blocked"
                        ? "destructive"
                        : "secondary"
                    }
                  >
                    {customer.status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
          {customers.status === "CanLoadMore" ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => customers.loadMore(10)}
            >
              Load more customers
            </Button>
          ) : null}
        </CardContent>
      </Card>

      <Card className="border-white/10 bg-card/80">
        <CardHeader>
          <CardTitle className="text-base">Platform audit trail</CardTitle>
          <CardDescription>
            Workspace lifecycle actions by the owner.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {audit.results.map((entry) => (
            <div
              key={entry._id}
              className="flex items-start gap-3 border-l border-primary/30 pl-3"
            >
              {entry.action === "workspace.suspended" ? (
                <CircleAlert className="mt-0.5 size-4 text-amber-400" />
              ) : (
                <CheckCircle2 className="mt-0.5 size-4 text-emerald-400" />
              )}
              <div className="min-w-0 text-sm">
                <p className="font-medium">{formatAction(entry.action)}</p>
                <p className="text-xs text-muted-foreground">
                  {entry.actorEmail} · {formatDate(entry.createdAt)}
                </p>
                {entry.reason ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {entry.reason}
                  </p>
                ) : null}
              </div>
            </div>
          ))}
          {audit.status === "LoadingFirstPage" ? (
            <Skeleton className="h-16" />
          ) : null}
          {audit.status === "CanLoadMore" ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => audit.loadMore(5)}
            >
              Load earlier activity
            </Button>
          ) : null}
          {audit.status === "Exhausted" && audit.results.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No platform actions recorded.
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

function WorkspaceStatus({ status }: { status: "active" | "suspended" }) {
  return (
    <Badge variant={status === "active" ? "default" : "destructive"}>
      {status}
    </Badge>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      {label}
      {children}
    </label>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-border/60 bg-background/40 p-3">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 truncate font-medium">{value}</p>
    </div>
  );
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatTimestamp(value?: number) {
  if (value === undefined) return "—";
  return new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatAction(action: string) {
  return action
    .replace("workspace.", "")
    .replaceAll("_", " ")
    .replace(/^\w/, (letter) => letter.toUpperCase());
}
