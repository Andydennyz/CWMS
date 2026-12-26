import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Search } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import CheckInForm, { type KnownVehicle } from "./-components/check-in-form.tsx";
import RequirePermission from "@/components/app/require-permission.tsx";
import PageHeader from "@/components/page-header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { api } from "@/convex/_generated/api.js";
import { normalizePlate } from "@/convex/shared/carWash.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";

export const Route = createFileRoute("/_app/car-wash/check-in")({
  validateSearch: z.object({
    plate: z.string().optional().catch(undefined),
    customerId: z.string().optional().catch(undefined),
  }),
  head: () => ({ meta: [{ title: "Check in a vehicle" }] }),
  component: () => (
    <RequirePermission anyOf={["washes.operate"]}>
      <CheckInPage />
    </RequirePermission>
  ),
});

function PlateForm({ initial }: { initial: string }) {
  const navigate = Route.useNavigate();
  const [value, setValue] = useState(initial);
  const valid = normalizePlate(value).length >= 3;

  return (
    <form
      className="flex max-w-md gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) {
          void navigate({ search: (s) => ({ ...s, plate: value.trim().toUpperCase() }), replace: true });
        }
      }}
    >
      <Input
        autoFocus={!initial}
        aria-label="Registration number"
        placeholder="KDA 123A"
        className="h-11 font-mono text-lg uppercase"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <Button type="submit" size="lg" className="h-11" disabled={!valid}>
        <Search />
        Find
      </Button>
    </form>
  );
}

function CheckInPage() {
  const { plate = "" } = Route.useSearch();
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Button variant="ghost" size="sm" nativeButton={false} render={<Link to="/car-wash" />}>
        <ArrowLeft />
        Queue
      </Button>
      <PageHeader
        eyebrow="Car wash"
        title="Check in a vehicle"
        description="Start with the registration number. Returning vehicles fill themselves in."
      />
      <PlateForm key={plate} initial={plate} />
      {normalizePlate(plate).length >= 3 ? <VehicleLookup key={plate} plate={plate} /> : null}
    </div>
  );
}

function VehicleLookup({ plate }: { plate: string }) {
  const { customerId } = Route.useSearch();
  const known = useAuthedQuery(api.washes.vehicles.findByPlate, { plate });
  const profile = useAuthedQuery(api.customers.queries.get, customerId ? { customerId } : "skip");

  if (known === undefined || (customerId && profile === undefined)) {
    return <Skeleton className="h-96" />;
  }
  if (known?.openJob) {
    return (
      <div className="space-y-3 rounded-xl border bg-card p-5">
        <p>
          {plate} is already in the queue as <span className="font-mono">{known.openJob.number}</span>.
        </p>
        <Button
          nativeButton={false}
          render={<Link to="/car-wash/$jobId" params={{ jobId: known.openJob._id }} />}
        >
          Open that job
        </Button>
      </div>
    );
  }
  return <KnownForm plate={plate} known={known} profile={profile?.customer} />;
}

function KnownForm({
  plate,
  known,
  profile,
}: {
  plate: string;
  known: KnownVehicle;
  profile?: { _id: NonNullable<KnownVehicle>["vehicle"]["customerId"]; fullName: string; phone: string };
}) {
  // A customer chosen on their profile wins over the vehicle's previous owner.
  const customer = profile ?? known?.customer;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {known ? "Returning vehicle. Check the details below." : "New vehicle. Fill in its details."}
      </p>
      <CheckInForm
        plate={plate}
        known={known}
        initialCustomer={
          customer
            ? { kind: "existing", customerId: customer._id, label: `${customer.fullName} · ${customer.phone}` }
            : { kind: "none" }
        }
      />
    </div>
  );
}
