import { useMutation } from "convex/react";
import { useState } from "react";
import PaymentForm from "./payment-form.tsx";
import ServicesDialog from "./services-dialog.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import PaymentBadge from "@/components/payment-badge.tsx";
import ReasonDialog from "@/components/reason-dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Separator } from "@/components/ui/separator.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { PAYMENT_METHODS } from "@/convex/shared/carWash.ts";
import { useMoney } from "@/hooks/use-money.ts";
import { formatDateTime } from "@/lib/format.ts";
import { runAction } from "@/lib/run-action.ts";
import { cn } from "@/lib/utils.ts";

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-3 text-sm", strong && "text-base font-semibold")}>
      <span className="min-w-0 break-words">{label}</span>
      <span className="font-mono whitespace-nowrap">{value}</span>
    </div>
  );
}

function PaymentList({ payments }: { payments: Doc<"payments">[] }) {
  const { can } = useWorkspace();
  const money = useMoney();
  const reverse = useMutation(api.payments.reverse);
  const [reversing, setReversing] = useState<Doc<"payments">>();
  if (payments.length === 0) return null;

  return (
    <>
      <Separator />
      <ul className="space-y-2">
        {payments.map((payment) => (
          <li key={payment._id} className="flex items-start justify-between gap-3 text-sm">
            <span className="min-w-0">
              <span className={cn("block", payment.status === "reversed" && "line-through")}>
                {PAYMENT_METHODS[payment.method]} {payment.reference ?? ""}
              </span>
              <span className="block font-mono text-xs text-muted-foreground">
                {payment.number} · {formatDateTime(payment.receivedAt)} · {payment.receivedByName}
              </span>
              {payment.status === "reversed" ? (
                <span className="block text-xs text-destructive">
                  Reversed by {payment.reversedByName}: {payment.reversedReason}
                </span>
              ) : null}
            </span>
            <span className="flex flex-col items-end gap-1">
              <span className={cn("font-mono", payment.status === "reversed" && "line-through")}>
                {money(payment.amountCents)}
              </span>
              {payment.status === "posted" && can("payments.reverse") ? (
                <Button size="xs" variant="ghost" onClick={() => setReversing(payment)}>
                  Reverse
                </Button>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      {reversing ? (
        <ReasonDialog
          title={`Reverse ${reversing.number}`}
          description={`${money(reversing.amountCents)} will be taken back off this job. The record stays.`}
          confirmLabel="Reverse payment"
          destructive
          onClose={() => setReversing(undefined)}
          onConfirm={(reason) =>
            runAction(
              () => reverse({ paymentId: reversing._id as Id<"payments">, reason }),
              "Payment reversed",
              "Could not reverse the payment",
            )
          }
        />
      ) : null}
    </>
  );
}

export default function JobMoney({
  job,
  payments,
}: {
  job: Doc<"washJobs">;
  payments: Doc<"payments">[];
}) {
  const { can } = useWorkspace();
  const money = useMoney();
  const approveCredit = useMutation(api.washes.jobs.approveCredit);
  const [dialog, setDialog] = useState<"services" | "credit">();
  const balance = job.totalCents - job.paidCents;
  const open = job.status === "open";

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="font-heading">Bill</CardTitle>
        <PaymentBadge status={job.paymentStatus} />
      </CardHeader>
      <CardContent className="space-y-3">
        {job.items.map((item) => (
          <Line key={item.serviceId} label={item.name} value={money(item.priceCents)} />
        ))}
        {job.discountCents > 0 ? (
          <Line label={`Discount: ${job.discountReason}`} value={`-${money(job.discountCents)}`} />
        ) : null}
        <Separator />
        <Line label="Total" value={money(job.totalCents)} strong />
        <Line label="Paid" value={money(job.paidCents)} />
        <Line label="Balance" value={money(balance)} strong />
        {job.creditReason && balance > 0 ? (
          <p className="text-xs text-muted-foreground">
            Credit authorised by {job.creditByName}: {job.creditReason}
          </p>
        ) : null}
        <PaymentList payments={payments} />
        {can("payments.record") && balance > 0 && job.status !== "cancelled" ? (
          <PaymentForm key={balance} jobId={job._id} balanceCents={balance} />
        ) : null}
        <div className="flex flex-wrap gap-2">
          {open && !job.passedAt && can("washes.operate") ? (
            <Button size="sm" variant="secondary" onClick={() => setDialog("services")}>
              Change services
            </Button>
          ) : null}
          {open && balance > 0 && !job.creditReason && can("payments.credit") ? (
            <Button size="sm" variant="secondary" onClick={() => setDialog("credit")}>
              Authorise credit
            </Button>
          ) : null}
        </div>
      </CardContent>
      {dialog === "services" ? <ServicesDialog job={job} onClose={() => setDialog(undefined)} /> : null}
      {dialog === "credit" ? (
        <ReasonDialog
          title="Release on credit"
          description={`Allows ${job.plate} to leave owing ${money(balance)}. Your name is recorded.`}
          confirmLabel="Authorise credit"
          onClose={() => setDialog(undefined)}
          onConfirm={(reason) =>
            runAction(
              () => approveCredit({ jobId: job._id, reason }),
              "Credit authorised",
              "Could not authorise credit",
            )
          }
        />
      ) : null}
    </Card>
  );
}
