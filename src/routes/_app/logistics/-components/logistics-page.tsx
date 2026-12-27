import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { createElement, useState } from "react";
import { ClipboardList, Copy, Plus, Truck, Wrench } from "lucide-react";
import { toast } from "sonner";
import PageHeader from "@/components/page-header.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel";
import { businessDay } from "@/convex/shared/time.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useMoney } from "@/hooks/use-money.ts";
import { errorMessage } from "@/lib/errors.ts";

type Board = NonNullable<FunctionReturnType<typeof api.carpet.delivery.board>>;
type Run = Board[number];
type Stop = Run["stops"][number];
type FleetVehicle =
  FunctionReturnType<typeof api.carpet.fleet.vehicles> extends (infer Vehicle)[]
    ? Vehicle
    : never;
type Driver =
  FunctionReturnType<typeof api.carpet.delivery.drivers> extends (infer Row)[]
    ? Row
    : never;
type OrderOption =
  FunctionReturnType<
    typeof api.carpet.delivery.orderOptions
  > extends (infer Order)[]
    ? Order
    : never;

const fieldClass = "h-10 w-full rounded-md border bg-background px-3 text-sm";

function statusLabel(status: string) {
  return status.replaceAll("_", " ");
}

function StopBadge({ status }: { status: string }) {
  const variant =
    status === "customer_issue"
      ? "destructive"
      : status === "customer_confirmed" || status === "manager_overridden"
        ? "secondary"
        : "outline";
  return <Badge variant={variant}>{statusLabel(status)}</Badge>;
}

export default function LogisticsPage() {
  const { branches, branchId, employee, can } = useWorkspace();
  const activeBranch = branches.find((branch) => branch.active);
  const selectedBranchId = branchId ?? employee.branchId ?? activeBranch?._id;
  const dispatch = can("carpets.dispatch");
  const drive = can("carpets.drive");
  const [tab, setTab] = useState(dispatch ? "dispatch" : "driver");

  if (!dispatch && !drive) {
    return (
      <div className="rounded-xl border p-6 text-sm text-muted-foreground">
        Your role does not have carpet dispatch or driver access.
      </div>
    );
  }

  const availableTabs = [
    ...(dispatch
      ? [{ value: "dispatch", label: "Dispatch board", icon: ClipboardList }]
      : []),
    ...(drive ? [{ value: "driver", label: "Driver view", icon: Truck }] : []),
    ...(dispatch
      ? [{ value: "fleet", label: "Drivers & vehicles", icon: Wrench }]
      : []),
  ];
  const selectedTab = availableTabs.some((item) => item.value === tab)
    ? tab
    : availableTabs[0]?.value;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Carpet operations"
        title="Pickup and delivery"
        description="Plan branch runs, capture pickup proof, and track customer-confirmed delivery."
      />
      {selectedBranchId ? (
        <Tabs value={selectedTab} onValueChange={(value) => setTab(value)}>
          <div className="overflow-x-auto overflow-y-hidden pb-1">
            <TabsList>
              {availableTabs.map((item) => (
                <TabsTrigger key={item.value} value={item.value}>
                  {createElement(item.icon)}
                  {item.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {dispatch ? (
            <TabsContent value="dispatch" className="pt-3">
              <DispatchBoard branchId={selectedBranchId} />
            </TabsContent>
          ) : null}
          {drive ? (
            <TabsContent value="driver" className="pt-3">
              <DriverView />
            </TabsContent>
          ) : null}
          {dispatch ? (
            <TabsContent value="fleet" className="pt-3">
              <FleetPanel branchId={selectedBranchId} />
            </TabsContent>
          ) : null}
        </Tabs>
      ) : (
        <p className="rounded-xl border p-5 text-sm text-muted-foreground">
          Select an active branch before managing carpet runs.
        </p>
      )}
    </div>
  );
}

function DispatchBoard({ branchId }: { branchId: Id<"branches"> }) {
  const [serviceDate, setServiceDate] = useState(() => businessDay(new Date()));
  const [label, setLabel] = useState("");
  const board = useAuthedQuery(api.carpet.delivery.board, {
    branchId,
    serviceDate,
  });
  const drivers = useAuthedQuery(api.carpet.delivery.drivers, { branchId });
  const vehicles = useAuthedQuery(api.carpet.fleet.vehicles, { branchId });
  const createRun = useMutation(api.carpet.delivery.createRun);
  const pickupOrders = useAuthedQuery(api.carpet.delivery.orderOptions, {
    branchId,
    kind: "pickup",
  });
  const deliveryOrders = useAuthedQuery(api.carpet.delivery.orderOptions, {
    branchId,
    kind: "delivery",
  });
  const [creating, setCreating] = useState(false);

  async function submitRun() {
    setCreating(true);
    try {
      await createRun({
        branchId,
        serviceDate,
        label: label.trim() || undefined,
      });
      setLabel("");
      toast.success("Delivery run created");
    } catch (error) {
      toast.error(errorMessage(error, "Could not create delivery run"));
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-end sm:justify-between">
        <label className="space-y-1.5 text-sm font-medium">
          Run date
          <Input
            type="date"
            value={serviceDate}
            onChange={(event) => {
              if (event.target.value) setServiceDate(event.target.value);
            }}
          />
        </label>
        <label className="space-y-1.5 text-sm font-medium sm:min-w-56">
          Run name (optional)
          <Input
            maxLength={80}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Morning route"
          />
        </label>
        <Button disabled={creating} onClick={() => void submitRun()}>
          <Plus />
          Create run
        </Button>
      </div>
      {board === undefined || !drivers || !vehicles ? (
        <Skeleton className="h-52" />
      ) : board.length === 0 ? (
        <p className="rounded-xl border p-8 text-center text-sm text-muted-foreground">
          No runs planned for this date.
        </p>
      ) : (
        <div className="space-y-4">
          {board.map((run) => (
            <RunCard
              key={run._id}
              run={run}
              drivers={drivers}
              vehicles={vehicles}
              pickupOrders={pickupOrders ?? []}
              deliveryOrders={deliveryOrders ?? []}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function RunCard({
  run,
  drivers,
  vehicles,
  pickupOrders,
  deliveryOrders,
}: {
  run: Run;
  drivers: Driver[];
  vehicles: FleetVehicle[];
  pickupOrders: OrderOption[];
  deliveryOrders: OrderOption[];
}) {
  const assignRun = useMutation(api.carpet.delivery.assignRun);
  const [assigning, setAssigning] = useState(false);

  async function assign(
    driverEmployeeId: Id<"employees"> | null,
    vehicleId: Id<"carpetFleetVehicles"> | null,
  ) {
    setAssigning(true);
    try {
      await assignRun({ runId: run._id, driverEmployeeId, vehicleId });
      toast.success("Run assignment saved");
    } catch (error) {
      toast.error(errorMessage(error, "Could not assign run"));
    } finally {
      setAssigning(false);
    }
  }

  return (
    <Card>
      <CardHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="font-heading">
            {run.label || "Delivery run"}
          </CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            {run.serviceDate} · {run.stops.length} stops
          </p>
        </div>
        <Badge variant="outline">{statusLabel(run.status)}</Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm font-medium">
            Driver
            <select
              className={fieldClass}
              value={run.driverEmployeeId ?? ""}
              disabled={assigning || run.status === "completed"}
              onChange={(event) =>
                void assign(
                  event.target.value
                    ? (event.target.value as Id<"employees">)
                    : null,
                  run.vehicleId ?? null,
                )
              }
            >
              <option value="">Unassigned</option>
              {drivers.map((driver) => (
                <option key={driver._id} value={driver._id}>
                  {driver.fullName} · {driver.number}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5 text-sm font-medium">
            Business vehicle
            <select
              className={fieldClass}
              value={run.vehicleId ?? ""}
              disabled={assigning || run.status === "completed"}
              onChange={(event) =>
                void assign(
                  run.driverEmployeeId ?? null,
                  event.target.value
                    ? (event.target.value as Id<"carpetFleetVehicles">)
                    : null,
                )
              }
            >
              <option value="">No vehicle</option>
              {vehicles
                .filter((vehicle) => vehicle.active)
                .map((vehicle) => (
                  <option key={vehicle._id} value={vehicle._id}>
                    {vehicle.registration} ·{" "}
                    {[vehicle.make, vehicle.model].filter(Boolean).join(" ")}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <div className="space-y-3">
          {run.stops.map((stop) => (
            <DispatchStop key={stop._id} stop={stop} />
          ))}
          {run.status !== "completed" ? (
            <AddStop
              runId={run._id}
              pickupOrders={pickupOrders}
              deliveryOrders={deliveryOrders}
            />
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

function DispatchStop({ stop }: { stop: Stop }) {
  const { can } = useWorkspace();
  const issueLink = useMutation(api.carpet.delivery.issueConfirmationLink);
  const override = useMutation(api.carpet.delivery.overrideConfirmation);
  const [url, setUrl] = useState("");
  const [reason, setReason] = useState("");
  const [working, setWorking] = useState(false);

  async function createLink() {
    setWorking(true);
    try {
      const { token } = await issueLink({ stopId: stop._id });
      setUrl(new URL(`/carpet-delivery/${token}`, window.location.origin).href);
      toast.success("Customer confirmation link created");
    } catch (error) {
      toast.error(errorMessage(error, "Could not create customer link"));
    } finally {
      setWorking(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Customer link copied");
    } catch (error) {
      toast.error(errorMessage(error, "Could not copy customer link"));
    }
  }

  async function submitOverride() {
    setWorking(true);
    try {
      await override({ stopId: stop._id, reason });
      setReason("");
      toast.success("Manager override recorded");
    } catch (error) {
      toast.error(errorMessage(error, "Could not record manager override"));
    } finally {
      setWorking(false);
    }
  }

  return (
    <article className="space-y-3 rounded-lg border p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">
            {stop.sequence}. {stop.kind === "pickup" ? "Pickup" : "Delivery"} ·{" "}
            {stop.order?.number ?? "Order unavailable"}
          </p>
          <p className="text-sm text-muted-foreground">
            {stop.order?.customerName} · {stop.location}
          </p>
          <p className="text-xs text-muted-foreground">
            {stop.expectedCarpetCount} carpets
            {stop.actualCarpetCount !== undefined
              ? ` · collected ${stop.actualCarpetCount}`
              : ""}
          </p>
        </div>
        <StopBadge status={stop.status} />
      </div>
      {stop.proofs.length ? (
        <div className="flex flex-wrap gap-2">
          {stop.proofs.map((proof) => (
            <img
              key={proof._id}
              src={`/api/carpet-delivery-proofs?proofId=${proof._id}`}
              alt={proof.caption || "Pickup proof"}
              className="h-20 w-20 rounded-md border object-cover"
            />
          ))}
        </div>
      ) : null}
      {stop.driverCompletedAt ? (
        <p className="text-xs text-muted-foreground">
          Driver marked complete by {stop.driverCompletedByName} ·{" "}
          {new Date(stop.driverCompletedAt).toLocaleString()}
        </p>
      ) : null}
      {stop.customerRespondedAt ? (
        <p className="text-xs text-muted-foreground">
          Customer{" "}
          {stop.status === "customer_issue" ? "reported an issue" : "confirmed"}{" "}
          as {stop.customerName} ·{" "}
          {new Date(stop.customerRespondedAt).toLocaleString()}
          {stop.customerNote ? ` · ${stop.customerNote}` : ""}
        </p>
      ) : null}
      {stop.managerOverrideAt ? (
        <p className="rounded-md bg-muted p-3 text-sm">
          Override by {stop.managerOverrideByName} ·{" "}
          {new Date(stop.managerOverrideAt).toLocaleString()}:{" "}
          {stop.managerOverrideReason}
        </p>
      ) : null}
      {stop.driverNote ? (
        <p className="text-sm text-muted-foreground">
          Driver note: {stop.driverNote}
        </p>
      ) : null}
      {stop.status === "driver_completed" && can("carpets.dispatch") ? (
        <div className="space-y-2">
          <Button
            size="sm"
            variant="outline"
            disabled={working}
            onClick={() => void createLink()}
          >
            {url
              ? "Create new customer link"
              : "Create customer confirmation link"}
          </Button>
          {url ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                readOnly
                value={url}
                aria-label="Customer confirmation link"
                onFocus={(event) => event.currentTarget.select()}
              />
              <Button variant="secondary" onClick={() => void copyLink()}>
                <Copy />
                Copy
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      {(stop.status === "driver_completed" ||
        stop.status === "customer_issue") &&
      can("carpets.deliveryOverride") ? (
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <Textarea
            maxLength={500}
            rows={2}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Required reason for overriding customer confirmation"
          />
          <Button
            variant="destructive"
            disabled={working || !reason.trim()}
            onClick={() => void submitOverride()}
          >
            Record manager override
          </Button>
        </div>
      ) : null}
    </article>
  );
}

function AddStop({
  runId,
  pickupOrders,
  deliveryOrders,
}: {
  runId: Id<"carpetDeliveryRuns">;
  pickupOrders: OrderOption[];
  deliveryOrders: OrderOption[];
}) {
  const addStop = useMutation(api.carpet.delivery.addStop);
  const [kind, setKind] = useState<"pickup" | "delivery">("pickup");
  const [orderId, setOrderId] = useState("");
  const [adding, setAdding] = useState(false);
  const orders = kind === "pickup" ? pickupOrders : deliveryOrders;

  async function submit() {
    if (!orderId) return;
    setAdding(true);
    try {
      await addStop({
        runId,
        orderId: orderId as Id<"carpetOrders">,
        kind,
      });
      setOrderId("");
      toast.success("Stop added to run");
    } catch (error) {
      toast.error(errorMessage(error, "Could not add stop"));
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="grid gap-2 rounded-lg border border-dashed p-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
      <label className="space-y-1.5 text-sm font-medium">
        Stop type
        <select
          className={fieldClass}
          value={kind}
          onChange={(event) => {
            setKind(event.target.value as "pickup" | "delivery");
            setOrderId("");
          }}
        >
          <option value="pickup">Pickup</option>
          <option value="delivery">Delivery (QC passed)</option>
        </select>
      </label>
      <label className="space-y-1.5 text-sm font-medium">
        Order
        <select
          className={fieldClass}
          value={orderId}
          onChange={(event) => setOrderId(event.target.value)}
        >
          <option value="">Select an order</option>
          {orders.map((order) => (
            <option key={order._id} value={order._id}>
              {order.number} · {order.customerName} · {order.carpetCount}{" "}
              carpets
            </option>
          ))}
        </select>
      </label>
      <Button disabled={adding || !orderId} onClick={() => void submit()}>
        <Plus />
        Add stop
      </Button>
    </div>
  );
}

function DriverView() {
  const [serviceDate, setServiceDate] = useState(() => businessDay(new Date()));
  const runs = useAuthedQuery(api.carpet.delivery.myRuns, { serviceDate });

  return (
    <div className="space-y-4">
      <label className="block max-w-xs space-y-1.5 text-sm font-medium">
        Run date
        <Input
          type="date"
          value={serviceDate}
          onChange={(event) => {
            if (event.target.value) setServiceDate(event.target.value);
          }}
        />
      </label>
      {runs === undefined ? (
        <Skeleton className="h-48" />
      ) : runs.length === 0 ? (
        <p className="rounded-xl border p-8 text-center text-sm text-muted-foreground">
          No runs assigned to you for this date.
        </p>
      ) : (
        <div className="space-y-4">
          {runs.map((run) => (
            <Card key={run._id}>
              <CardHeader>
                <CardTitle className="font-heading">
                  {run.label || "My delivery run"}
                </CardTitle>
                <p className="text-sm text-muted-foreground">
                  {run.serviceDate} · {run.vehicleRegistration ?? "No vehicle"}
                </p>
              </CardHeader>
              <CardContent className="space-y-3">
                {run.stops.map((stop) => (
                  <DriverStopCard key={stop._id} stop={stop} />
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function DriverStopCard({ stop }: { stop: Stop }) {
  const completeStop = useMutation(api.carpet.delivery.completeStop);
  const issueLink = useMutation(api.carpet.delivery.issueConfirmationLink);
  const generateUpload = useMutation(
    api.carpet.deliveryPhotos.generateUploadUrl,
  );
  const attachPhoto = useMutation(api.carpet.deliveryPhotos.attach);
  const [count, setCount] = useState(String(stop.expectedCarpetCount));
  const [note, setNote] = useState("");
  const [uploading, setUploading] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [confirmationUrl, setConfirmationUrl] = useState("");

  async function upload(file: File, input: HTMLInputElement) {
    input.value = "";
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Choose a JPEG, PNG, or WebP photo");
      return;
    }
    if (file.size <= 0 || file.size > 8 * 1024 * 1024) {
      toast.error("Photo must be no larger than 8 MB");
      return;
    }
    setUploading(true);
    try {
      const { uploadUrl, uploadTicketId } = await generateUpload({
        stopId: stop._id,
      });
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!response.ok)
        throw new Error(`Photo upload failed (${response.status})`);
      const payload: unknown = await response.json();
      if (
        typeof payload !== "object" ||
        payload === null ||
        !("storageId" in payload) ||
        typeof payload.storageId !== "string"
      ) {
        throw new Error("The photo upload response was invalid");
      }
      const result = await attachPhoto({
        stopId: stop._id,
        uploadTicketId,
        storageId: payload.storageId as Id<"_storage">,
      });
      if (!result.ok) throw new Error(result.message);
      toast.success("Pickup proof photo saved");
    } catch (error) {
      toast.error(errorMessage(error, "Could not upload pickup proof"));
    } finally {
      setUploading(false);
    }
  }

  async function markComplete() {
    setCompleting(true);
    try {
      const result = await completeStop({
        stopId: stop._id,
        actualCarpetCount:
          stop.kind === "pickup" && count.trim() ? Number(count) : undefined,
        note: note.trim() || undefined,
      });
      if (result.status === "driver_completed") {
        setConfirmationUrl(
          new URL(`/carpet-delivery/${result.token}`, window.location.origin)
            .href,
        );
        toast.success(
          "Driver stop recorded. Customer confirmation is still required.",
        );
      }
      setNote("");
    } catch (error) {
      toast.error(errorMessage(error, "Could not complete this stop"));
    } finally {
      setCompleting(false);
    }
  }

  async function copyConfirmationLink() {
    try {
      await navigator.clipboard.writeText(confirmationUrl);
      toast.success("Customer confirmation link copied");
    } catch (error) {
      toast.error(errorMessage(error, "Could not copy customer link"));
    }
  }

  async function createConfirmationLink() {
    setCompleting(true);
    try {
      const { token } = await issueLink({ stopId: stop._id });
      setConfirmationUrl(
        new URL(`/carpet-delivery/${token}`, window.location.origin).href,
      );
      toast.success("Customer confirmation link created");
    } catch (error) {
      toast.error(errorMessage(error, "Could not create customer link"));
    } finally {
      setCompleting(false);
    }
  }

  const isPending = stop.status === "pending";
  return (
    <article className="space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">
            {stop.sequence}. {stop.kind === "pickup" ? "Pickup" : "Delivery"} ·{" "}
            {stop.order?.number}
          </p>
          <p className="text-sm">{stop.order?.customerName}</p>
          <p className="text-sm text-muted-foreground">{stop.location}</p>
          {stop.order?.customerPhone ? (
            <a
              className="text-sm text-primary underline"
              href={`tel:${stop.order.customerPhone}`}
            >
              Call customer
            </a>
          ) : null}
        </div>
        <StopBadge status={stop.status} />
      </div>
      <p className="text-sm">
        Expected count: {stop.expectedCarpetCount}
        {stop.actualCarpetCount !== undefined
          ? ` · collected: ${stop.actualCarpetCount}`
          : ""}
      </p>
      {stop.proofs.length ? (
        <div className="flex flex-wrap gap-2">
          {stop.proofs.map((proof) => (
            <img
              key={proof._id}
              src={`/api/carpet-delivery-proofs?proofId=${proof._id}`}
              alt={proof.caption || "Pickup proof"}
              className="h-20 w-20 rounded-md border object-cover"
            />
          ))}
        </div>
      ) : null}
      {isPending && stop.kind === "pickup" ? (
        <label className="block space-y-1.5 text-sm font-medium">
          Add pickup proof photo
          <Input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={uploading}
            capture="environment"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload(file, event.currentTarget);
            }}
          />
        </label>
      ) : null}
      {isPending ? (
        <div className="space-y-2">
          {stop.kind === "pickup" ? (
            <label className="block space-y-1.5 text-sm font-medium">
              Carpet count collected
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={30}
                value={count}
                onChange={(event) => setCount(event.target.value)}
              />
            </label>
          ) : null}
          <label className="block space-y-1.5 text-sm font-medium">
            Note{" "}
            {stop.kind === "pickup"
              ? "(required if count differs)"
              : "(optional)"}
            <Textarea
              maxLength={500}
              rows={2}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <Button
            className="w-full"
            disabled={
              completing ||
              uploading ||
              (stop.kind === "pickup" &&
                (!stop.proofs.length ||
                  !count.trim() ||
                  !Number.isInteger(Number(count))))
            }
            onClick={() => void markComplete()}
          >
            {stop.kind === "pickup" ? "Confirm pickup" : "Mark delivered"}
          </Button>
        </div>
      ) : null}
      {stop.status === "driver_completed" && !confirmationUrl ? (
        <Button
          className="w-full"
          variant="outline"
          disabled={completing}
          onClick={() => void createConfirmationLink()}
        >
          Create customer confirmation link
        </Button>
      ) : null}
      {confirmationUrl && stop.status === "driver_completed" ? (
        <div className="space-y-2 rounded-lg bg-muted p-3">
          <p className="text-sm font-medium">
            The driver recorded this {stop.kind}, but the customer has not
            confirmed it. Share this link manually:
          </p>
          <Input
            readOnly
            value={confirmationUrl}
            aria-label="Customer delivery confirmation link"
            onFocus={(event) => event.currentTarget.select()}
          />
          <Button
            className="w-full"
            variant="secondary"
            onClick={() => void copyConfirmationLink()}
          >
            <Copy />
            Copy link
          </Button>
        </div>
      ) : null}
      {stop.customerRespondedAt ? (
        <p className="text-sm text-muted-foreground">
          Customer response:{" "}
          {stop.status === "customer_issue" ? "issue reported" : "confirmed"} ·{" "}
          {new Date(stop.customerRespondedAt).toLocaleString()}
        </p>
      ) : null}
    </article>
  );
}

function FleetPanel({ branchId }: { branchId: Id<"branches"> }) {
  const vehicles = useAuthedQuery(api.carpet.fleet.vehicles, { branchId });
  const drivers = useAuthedQuery(api.carpet.delivery.drivers, { branchId });
  const saveVehicle = useMutation(api.carpet.fleet.saveVehicle);
  const addServiceRecord = useMutation(api.carpet.fleet.addServiceRecord);
  const [registration, setRegistration] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [selectedVehicleId, setSelectedVehicleId] =
    useState<Id<"carpetFleetVehicles">>();
  const [serviceDate, setServiceDate] = useState(() => businessDay(new Date()));
  const [nextServiceDate, setNextServiceDate] = useState("");
  const [serviceDescription, setServiceDescription] = useState("");
  const [odometer, setOdometer] = useState("");
  const [cost, setCost] = useState("");
  const [saving, setSaving] = useState(false);
  const history = useAuthedQuery(
    api.carpet.fleet.serviceHistory,
    selectedVehicleId ? { vehicleId: selectedVehicleId } : "skip",
  );
  const money = useMoney();

  async function submitVehicle() {
    setSaving(true);
    try {
      await saveVehicle({
        branchId,
        registration,
        make,
        model: model.trim() || undefined,
        active: true,
      });
      setRegistration("");
      setMake("");
      setModel("");
      toast.success("Business vehicle added");
    } catch (error) {
      toast.error(errorMessage(error, "Could not save business vehicle"));
    } finally {
      setSaving(false);
    }
  }

  async function submitServiceRecord() {
    if (!selectedVehicleId) return;
    setSaving(true);
    try {
      await addServiceRecord({
        vehicleId: selectedVehicleId,
        serviceDate,
        description: serviceDescription,
        odometerKm: odometer.trim() ? Number(odometer) : undefined,
        costCents: cost.trim() ? Math.round(Number(cost) * 100) : undefined,
        nextServiceDate: nextServiceDate || undefined,
      });
      setServiceDescription("");
      setOdometer("");
      setCost("");
      setNextServiceDate("");
      toast.success("Vehicle service recorded");
    } catch (error) {
      toast.error(errorMessage(error, "Could not record vehicle service"));
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(vehicle: FleetVehicle) {
    try {
      await saveVehicle({
        branchId,
        vehicleId: vehicle._id,
        registration: vehicle.registration,
        make: vehicle.make,
        model: vehicle.model,
        active: !vehicle.active,
      });
      toast.success(
        vehicle.active ? "Vehicle deactivated" : "Vehicle activated",
      );
    } catch (error) {
      toast.error(errorMessage(error, "Could not update vehicle"));
    }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(18rem,0.8fr)_minmax(0,1.2fr)]">
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="font-heading">Drivers</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {drivers?.map((driver) => (
              <div
                key={driver._id}
                className="flex items-center justify-between rounded-md border p-3 text-sm"
              >
                <span>{driver.fullName}</span>
                <span className="text-muted-foreground">{driver.number}</span>
              </div>
            )) ?? <Skeleton className="h-12" />}
            <p className="text-xs text-muted-foreground">
              Add or change drivers in Employees by assigning the Driver role
              and this branch. Drivers must sign in before they can be assigned
              to a run.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="font-heading">Business vehicles</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                maxLength={15}
                value={registration}
                onChange={(event) => setRegistration(event.target.value)}
                placeholder="Registration"
              />
              <Input
                maxLength={40}
                value={make}
                onChange={(event) => setMake(event.target.value)}
                placeholder="Make"
              />
              <Input
                maxLength={40}
                value={model}
                onChange={(event) => setModel(event.target.value)}
                placeholder="Model (optional)"
              />
              <Button
                disabled={saving || !registration.trim() || !make.trim()}
                onClick={() => void submitVehicle()}
              >
                <Plus />
                Add vehicle
              </Button>
            </div>
            {vehicles === undefined ? (
              <Skeleton className="h-24" />
            ) : vehicles.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No fleet vehicles yet.
              </p>
            ) : (
              <ul className="divide-y rounded-lg border">
                {vehicles.map((vehicle) => (
                  <li
                    key={vehicle._id}
                    className="flex flex-wrap items-center gap-2 p-3"
                  >
                    <button
                      className="min-w-0 flex-1 text-left"
                      onClick={() => setSelectedVehicleId(vehicle._id)}
                    >
                      <span className="block font-medium">
                        {vehicle.registration} · {vehicle.make} {vehicle.model}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {vehicle.active ? "Active" : "Inactive"}
                      </span>
                    </button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void toggleActive(vehicle)}
                    >
                      {vehicle.active ? "Deactivate" : "Activate"}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="font-heading">
            Vehicle service history
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!selectedVehicleId ? (
            <p className="text-sm text-muted-foreground">
              Select a fleet vehicle to view or add service history.
            </p>
          ) : (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="space-y-1.5 text-sm font-medium">
                  Service date
                  <Input
                    type="date"
                    value={serviceDate}
                    onChange={(event) => {
                      if (event.target.value)
                        setServiceDate(event.target.value);
                    }}
                  />
                </label>
                <label className="space-y-1.5 text-sm font-medium">
                  Odometer km (optional)
                  <Input
                    type="number"
                    min={0}
                    value={odometer}
                    onChange={(event) => setOdometer(event.target.value)}
                  />
                </label>
                <label className="space-y-1.5 text-sm font-medium">
                  Next service (optional)
                  <Input
                    type="date"
                    value={nextServiceDate}
                    onChange={(event) => setNextServiceDate(event.target.value)}
                  />
                </label>
                <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
                  Work performed
                  <Textarea
                    maxLength={500}
                    rows={2}
                    value={serviceDescription}
                    onChange={(event) =>
                      setServiceDescription(event.target.value)
                    }
                    placeholder="Describe maintenance or repairs"
                  />
                </label>
                <label className="space-y-1.5 text-sm font-medium">
                  Cost (optional)
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={cost}
                    onChange={(event) => setCost(event.target.value)}
                  />
                </label>
                <Button
                  disabled={saving || !serviceDescription.trim()}
                  onClick={() => void submitServiceRecord()}
                >
                  <Wrench />
                  Record service
                </Button>
              </div>
              {history === undefined ? (
                <Skeleton className="h-28" />
              ) : history.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No service history recorded.
                </p>
              ) : (
                <ol className="divide-y rounded-lg border">
                  {history.map((record) => (
                    <li key={record._id} className="space-y-1 p-3 text-sm">
                      <p className="font-medium">
                        {record.serviceDate} · {record.description}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {record.odometerKm !== undefined
                          ? `${record.odometerKm.toLocaleString()} km`
                          : ""}
                        {record.costCents !== undefined
                          ? ` · ${money(record.costCents)}`
                          : ""}
                        {record.nextServiceDate
                          ? ` · Next service ${record.nextServiceDate}`
                          : ""}
                        {` · Recorded by ${record.createdByName}`}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
