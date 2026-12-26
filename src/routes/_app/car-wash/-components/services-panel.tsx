import { Plus, Sparkles } from "lucide-react";
import { useState } from "react";
import ServiceForm from "./service-form.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel";
import { SERVICE_KINDS } from "@/convex/shared/carWash.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useMoney } from "@/hooks/use-money.ts";
import { formatDuration } from "@/lib/format.ts";

export default function ServicesPanel() {
  const { can } = useWorkspace();
  const money = useMoney();
  const services = useAuthedQuery(api.washes.setup.services, {});
  const settings = useAuthedQuery(api.washes.setup.settings, {});
  // `null` adds a new service, `undefined` keeps the dialog closed.
  const [editing, setEditing] = useState<Doc<"washServices"> | null>();
  if (!services || !settings) return <Skeleton className="h-64" />;
  const manage = can("washes.configure");

  const priceText = (service: Doc<"washServices">) => {
    if (service.pricing === "fixed") return money(service.priceCents ?? 0);
    const prices = Object.values(service.sizePrices ?? {});
    const low = Math.min(...prices);
    const high = Math.max(...prices);
    return low === high ? money(low) : `${money(low)} - ${money(high)}`;
  };

  return (
    <div className="space-y-3">
      {manage && services.length > 0 ? (
        <div className="flex justify-end">
          <Button onClick={() => setEditing(null)}>
            <Plus />
            Add service
          </Button>
        </div>
      ) : null}
      {services.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Sparkles />
            </EmptyMedia>
            <EmptyTitle>No services yet</EmptyTitle>
            <EmptyDescription>
              {manage
                ? "Add your washes, packages and add-ons with your own prices. Check-in needs at least one."
                : "Ask an administrator to add the price list."}
            </EmptyDescription>
          </EmptyHeader>
          {manage ? (
            <EmptyContent>
              <Button size="sm" onClick={() => setEditing(null)}>
                Add your first service
              </Button>
            </EmptyContent>
          ) : null}
        </Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {services.map((service) => (
            <div key={service._id} className="flex flex-col gap-2 rounded-xl border bg-card p-5">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 truncate font-heading font-semibold">{service.name}</p>
                <Badge variant={service.active ? "secondary" : "outline"}>
                  {service.active ? SERVICE_KINDS[service.kind] : "Off"}
                </Badge>
              </div>
              <p className="font-mono text-lg">{priceText(service)}</p>
              <p className="text-sm text-muted-foreground">
                {formatDuration(service.durationMinutes)}
                {service.description ? ` · ${service.description}` : ""}
              </p>
              {manage ? (
                <Button size="sm" variant="secondary" className="mt-auto w-fit" onClick={() => setEditing(service)}>
                  Edit
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      )}
      <Dialog
        open={editing !== undefined}
        onOpenChange={(open) => {
          if (!open) setEditing(undefined);
        }}
      >
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-heading">{editing ? "Edit service" : "Add service"}</DialogTitle>
          </DialogHeader>
          <ServiceForm
            service={editing ?? undefined}
            services={services}
            sizes={settings.sizes}
            onDone={() => setEditing(undefined)}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
