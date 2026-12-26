import { zodResolver } from "@hookform/resolvers/zod";
import { Link } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { Car, Plus } from "lucide-react";
import { useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { z } from "zod";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import TextField from "@/components/form/text-field.tsx";
import PaymentBadge from "@/components/payment-badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import VehicleFields from "@/components/vehicle-fields.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel";
import { sizeLabel, type VehicleSize } from "@/convex/shared/carWash.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useMoney } from "@/hooks/use-money.ts";
import { formatDate } from "@/lib/format.ts";
import { runAction } from "@/lib/run-action.ts";

const vehicleSchema = z.object({
  plate: z.string().trim().min(3, "Enter the registration"),
  make: z.string().trim().min(1, "Enter the make"),
  model: z.string(),
  color: z.string(),
  size: z.string().min(1, "Choose a size"),
});

function AddVehicleForm({
  customerId,
  sizes,
  onDone,
}: {
  customerId: Id<"customers">;
  sizes: VehicleSize[];
  onDone: () => void;
}) {
  const add = useMutation(api.washes.vehicles.add);
  const form = useForm({
    resolver: zodResolver(vehicleSchema),
    defaultValues: { plate: "", make: "", model: "", color: "", size: "" },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (vehicle) => {
    const ok = await runAction(
      () => add({ customerId, vehicle }),
      "Vehicle added",
      "Could not add the vehicle",
    );
    if (ok) onDone();
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <TextField label="Registration number" placeholder="KDA 123A" className="uppercase" error={errors.plate?.message} {...form.register("plate")} />
        <VehicleFields sizes={sizes} />
        <div className="flex justify-end">
          <Button type="submit" disabled={isSubmitting}>
            Add vehicle
          </Button>
        </div>
      </form>
    </FormProvider>
  );
}

/** Vehicles, wash history and any unpaid balance for one customer. */
export default function CustomerWashes({ customerId }: { customerId: Id<"customers"> }) {
  const { can } = useWorkspace();
  const money = useMoney();
  const data = useAuthedQuery(api.washes.queries.forCustomer, { customerId });
  const [adding, setAdding] = useState(false);
  if (data === null) return null;
  if (!data) return <Skeleton className="h-48" />;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-3">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="font-heading">Vehicles</CardTitle>
          {can("washes.operate") ? (
            <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
              <Plus />
              Add
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          {data.vehicles.length === 0 ? (
            <p className="text-sm text-muted-foreground">No vehicles yet.</p>
          ) : (
            <ul className="divide-y">
              {data.vehicles.map((vehicle) => (
                <li key={vehicle._id} className="flex items-center gap-3 py-2">
                  <Car className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-mono text-sm">{vehicle.plate}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[vehicle.color, vehicle.make, vehicle.model].filter(Boolean).join(" ")} ·{" "}
                      {sizeLabel(data.sizes, vehicle.size)}
                    </span>
                  </span>
                  {can("washes.operate") ? (
                    <Button
                      size="xs"
                      variant="ghost"
                      nativeButton={false}
                      render={<Link to="/car-wash/check-in" search={{ plate: vehicle.plate }} />}
                    >
                      Check in
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle className="font-heading">Car washes</CardTitle>
          {data.owingCents > 0 ? (
            <span className="ml-auto font-mono text-sm text-destructive">Owes {money(data.owingCents)}</span>
          ) : null}
          {can("washes.operate") ? (
            <Button
              size="sm"
              variant="secondary"
              nativeButton={false}
              render={<Link to="/car-wash/check-in" search={{ customerId }} />}
            >
              New check-in
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          {data.jobs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No washes recorded yet.</p>
          ) : (
            <ul className="divide-y">
              {data.jobs.map((job) => (
                <li key={job._id}>
                  <Link
                    to="/car-wash/$jobId"
                    params={{ jobId: job._id }}
                    className="flex items-center gap-3 py-2 hover:text-primary dark:hover:text-chart-1"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">
                        <span className="font-mono">{job.plate}</span> ·{" "}
                        {job.items.map((item) => item.name).join(", ")}
                      </span>
                      <span className="block font-mono text-xs text-muted-foreground">
                        {job.number} · {formatDate(job.arrivedAt)}
                        {job.status === "cancelled" ? " · cancelled" : ""}
                      </span>
                    </span>
                    <span className="font-mono text-sm">{money(job.totalCents)}</span>
                    <PaymentBadge status={job.paymentStatus} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-heading">Add vehicle</DialogTitle>
          </DialogHeader>
          <AddVehicleForm customerId={customerId} sizes={data.sizes} onDone={() => setAdding(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
