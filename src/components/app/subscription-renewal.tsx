import { useAction, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";

export default function SubscriptionRenewal({
  compact = false,
}: {
  compact?: boolean;
}) {
  const renewal = useQuery(api.subscriptions.renewalContext, {});
  const startPayment = useAction(api.mpesa.createWorkspaceSubscriptionStkPush);
  const [phone, setPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!renewal) return null;

  async function submitPayment() {
    setSubmitting(true);
    try {
      const result = await startPayment({ phone });
      toast.success(result.message);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not start M-Pesa payment.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className={
        compact
          ? "flex flex-col gap-3 rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 sm:flex-row sm:items-center sm:justify-between"
          : "w-full max-w-md space-y-4"
      }
    >
      <div className="space-y-1">
        <p className="text-sm font-semibold">Renew for KSh 400</p>
        <p className="text-xs text-muted-foreground">
          {renewal.pendingPayment
            ? "An M-Pesa request is awaiting confirmation."
            : "Pay by M-Pesa to activate or extend the workspace for 30 days."}
        </p>
      </div>
      {renewal.pendingPayment ? null : (
        <div className="flex w-full gap-2 sm:max-w-sm">
          <Input
            aria-label="M-Pesa phone number"
            className="min-w-0"
            placeholder="0712345678"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
          />
          <Button
            disabled={!phone.trim() || submitting}
            onClick={() => void submitPayment()}
          >
            {submitting ? "Sending…" : "Pay"}
          </Button>
        </div>
      )}
    </div>
  );
}
