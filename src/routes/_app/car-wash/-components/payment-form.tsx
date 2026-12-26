import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import SelectField from "@/components/form/select-field.tsx";
import TextField from "@/components/form/text-field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel";
import { PAYMENT_METHODS, type PaymentMethod } from "@/convex/shared/carWash.ts";
import { moneyInput, parseMoney } from "@/convex/shared/money.ts";
import { runAction } from "@/lib/run-action.ts";

const isMethod = (value: string): value is PaymentMethod => value in PAYMENT_METHODS;

/** Key this on the balance so the suggested amount follows it. */
export default function PaymentForm({
  jobId,
  balanceCents,
}: {
  jobId: Id<"washJobs">;
  balanceCents: number;
}) {
  const record = useMutation(api.payments.record);
  const [amount, setAmount] = useState(moneyInput(balanceCents));
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const amountCents = parseMoney(amount);
    if (amountCents === null) return void toast.error("Enter a valid amount");
    setBusy(true);
    await runAction(
      () => record({ jobId, amountCents, method, reference: reference || undefined }),
      "Payment recorded",
      "Could not record the payment",
    );
    setBusy(false);
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-3 rounded-lg bg-muted p-3">
      <div className="grid grid-cols-2 gap-3">
        <TextField label="Amount" name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <SelectField
          label="Method"
          value={method}
          options={PAYMENT_METHODS}
          onChange={(value) => {
            if (isMethod(value)) setMethod(value);
          }}
        />
      </div>
      {method === "cash" ? null : (
        <TextField
          label={method === "mpesa" ? "M-Pesa code" : "Transaction reference"}
          name="reference"
          placeholder={method === "mpesa" ? "QGH7XK2P9L" : undefined}
          className="uppercase"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        />
      )}
      {method === "mpesa" ? (
        <p className="text-xs text-muted-foreground">
          Confirm the money arrived on your M-Pesa line first. The code is not yet checked with Safaricom.
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={busy}>
        Record payment
      </Button>
    </form>
  );
}
