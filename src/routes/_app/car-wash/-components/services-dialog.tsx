import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import ServicePicker, { selectionTotals } from "./service-picker.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import TextField from "@/components/form/text-field.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { moneyInput, parseMoney } from "@/convex/shared/money.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useMoney } from "@/hooks/use-money.ts";
import { runAction } from "@/lib/run-action.ts";

export default function ServicesDialog({
  job,
  onClose,
}: {
  job: Doc<"washJobs">;
  onClose: () => void;
}) {
  const { can } = useWorkspace();
  const money = useMoney();
  const services = useAuthedQuery(api.washes.setup.services, {});
  const update = useMutation(api.washes.jobs.updateServices);
  const [selected, setSelected] = useState<string[]>(job.items.map((i) => i.serviceId));
  const [discount, setDiscount] = useState(job.discountCents ? moneyInput(job.discountCents) : "");
  const [reason, setReason] = useState(job.discountReason ?? "");

  const save = async () => {
    const discountCents = discount.trim() ? parseMoney(discount) : 0;
    if (discountCents === null) return void toast.error("Enter a valid discount");
    const ok = await runAction(
      () =>
        update({
          jobId: job._id,
          serviceIds: selected as Id<"washServices">[],
          discountCents,
          discountReason: reason || undefined,
        }),
      "Services updated",
      "Could not update the services",
    );
    if (ok) onClose();
  };

  const totals = services ? selectionTotals(services, job.size, selected, job.items) : undefined;

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-heading">Change services</DialogTitle>
        </DialogHeader>
        {services ? (
          <ServicePicker
            services={services}
            size={job.size}
            selected={selected}
            onChange={setSelected}
            locked={job.items}
          />
        ) : (
          <Skeleton className="h-48" />
        )}
        {can("payments.credit") ? (
          <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
            <TextField label="Discount" name="discount" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
            <TextField label="Reason for discount" name="discount-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-3">
          <p className="font-mono text-xl">
            {totals ? money(Math.max(totals.cents - (parseMoney(discount) ?? 0), 0)) : null}
          </p>
          <Button disabled={selected.length === 0} onClick={() => void save()}>
            Save services
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
