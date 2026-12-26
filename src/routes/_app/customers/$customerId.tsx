import { createFileRoute, notFound, rootRouteId } from "@tanstack/react-router";
import type { FunctionReturnType } from "convex/server";
import { MapPin, Pencil, Phone } from "lucide-react";
import { useState, type ReactNode } from "react";
import CustomerDialog from "./-components/customer-dialog.tsx";
import CustomerWashes from "./-components/customer-washes.tsx";
import StatusBadge from "./-components/status-badge.tsx";
import RequirePermission from "@/components/app/require-permission.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import AuditTimeline from "@/components/audit-timeline.tsx";
import PageHeader from "@/components/page-header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { api } from "@/convex/_generated/api.js";
import { CONTACT_CHANNELS, CUSTOMER_CATEGORIES } from "@/convex/shared/customers.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { formatDateTime } from "@/lib/format.ts";

export const Route = createFileRoute("/_app/customers/$customerId")({
  head: () => ({ meta: [{ title: "Customer profile" }] }),
  component: () => (
    <RequirePermission anyOf={["customers.view"]}>
      <ProfilePage />
    </RequirePermission>
  ),
});

type Profile = NonNullable<FunctionReturnType<typeof api.customers.queries.get>>;

function ProfilePage() {
  const { customerId } = Route.useParams();
  const data = useAuthedQuery(api.customers.queries.get, { customerId });
  if (data === undefined) return <Skeleton className="h-96" />;
  if (data === null) throw notFound({ routeId: rootRouteId });
  return <ProfileView {...data} />;
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm break-words">{children || "-"}</dd>
    </div>
  );
}

function ProfileView({ customer, branchName, history }: Profile) {
  const { can } = useWorkspace();
  const [editing, setEditing] = useState(false);
  const hasLocation = customer.latitude !== undefined && customer.longitude !== undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={customer.number}
        title={customer.fullName}
        description={
          <span className="flex items-center gap-2">
            {CUSTOMER_CATEGORIES[customer.category]}
            <StatusBadge status={customer.status} />
          </span>
        }
        actions={
          <>
            <Button variant="secondary" render={<a href={`tel:${customer.phoneNormalized}`} />} nativeButton={false}>
              <Phone />
              Call
            </Button>
            {hasLocation ? (
              <Button
                variant="secondary"
                nativeButton={false}
                render={
                  <a
                    href={`https://www.google.com/maps?q=${customer.latitude},${customer.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                  />
                }
              >
                <MapPin />
                Map
              </Button>
            ) : null}
            {can("customers.manage") ? (
              <Button onClick={() => setEditing(true)}>
                <Pencil />
                Edit
              </Button>
            ) : null}
          </>
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="font-heading">Details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Detail label="Phone">{customer.phone}</Detail>
              <Detail label="Alternative phone">{customer.altPhone}</Detail>
              <Detail label="Email">{customer.email}</Detail>
              <Detail label="Preferred channel">{CONTACT_CHANNELS[customer.preferredChannel]}</Detail>
              <Detail label="Address">{customer.address}</Detail>
              <Detail label="GPS">
                {hasLocation ? `${customer.latitude}, ${customer.longitude}` : ""}
              </Detail>
              <Detail label="Home branch">{branchName}</Detail>
              <Detail label="Registered">{formatDateTime(customer.registeredAt)}</Detail>
              <Detail label="Notes">{customer.notes}</Detail>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="font-heading">Record history</CardTitle>
          </CardHeader>
          <CardContent>
            <AuditTimeline entries={history} />
          </CardContent>
        </Card>
      </div>
      {can("washes.view") ? <CustomerWashes customerId={customer._id} /> : null}
      <p className="text-sm text-muted-foreground">
        Carpet orders and invoices will appear on this profile when those modules are built.
      </p>
      <CustomerDialog
        open={editing}
        onOpenChange={setEditing}
        customer={customer}
        onSaved={() => setEditing(false)}
      />
    </div>
  );
}
