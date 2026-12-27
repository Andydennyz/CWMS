import { useMutation, useQuery } from "convex/react";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Check, Printer, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { api } from "@/convex/_generated/api.js";
import { errorMessage } from "@/lib/errors.ts";

export const Route = createFileRoute("/carpet-delivery/$token")({
  head: () => ({
    meta: [
      { title: "Carpet handoff confirmation" },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: CarpetDeliveryConfirmationPage,
});

function CarpetDeliveryConfirmationPage() {
  const { token } = Route.useParams();
  const delivery = useQuery(api.carpet.delivery.publicConfirmation, { token });
  const confirm = useMutation(api.carpet.delivery.confirmPublic);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>();

  if (delivery === undefined) {
    return <Skeleton className="mx-auto mt-12 h-96 max-w-xl" />;
  }
  if (!delivery) {
    return (
      <main className="mx-auto max-w-xl p-5 pt-12">
        <h1 className="font-heading text-2xl font-semibold">
          Confirmation link unavailable
        </h1>
        <p className="mt-3 text-muted-foreground">
          This link is invalid or expired. Contact the carpet cleaning team for
          help.
        </p>
      </main>
    );
  }

  const isPickup = delivery.kind === "pickup";
  const handoffName = isPickup ? "pickup" : "delivery";

  async function submit(decision: "confirmed" | "issue") {
    setSubmitting(true);
    setError(undefined);
    try {
      await confirm({
        token,
        decision,
        customerName: name,
        note: note.trim() || undefined,
      });
    } catch (requestError) {
      setError(errorMessage(requestError, "Could not record your response"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto max-w-xl space-y-5 p-4 py-8 sm:py-12">
      <header className="space-y-2">
        <p className="text-sm font-medium tracking-wide text-primary uppercase">
          Carpet {handoffName}
        </p>
        <h1 className="font-heading text-3xl font-semibold">
          {isPickup ? "Pickup" : "Delivery"} confirmation
        </h1>
        <p className="text-muted-foreground">
          Order {delivery.orderNumber} · {delivery.serviceDate}
        </p>
      </header>

      <section className="space-y-3 rounded-xl border bg-card p-5">
        <h2 className="font-heading text-lg font-semibold">
          Carpet {handoffName} receipt
        </h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Prepared for</dt>
            <dd className="font-medium">{delivery.customerName}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Carpets</dt>
            <dd className="font-medium">{delivery.carpetCount}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-muted-foreground">
              {isPickup ? "Pickup location" : "Delivery location"}
            </dt>
            <dd className="font-medium">{delivery.location}</dd>
          </div>
          {delivery.driverName ? (
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">
                {isPickup ? "Collected by" : "Delivered by"}
              </dt>
              <dd className="font-medium">{delivery.driverName}</dd>
            </div>
          ) : null}
        </dl>
      </section>

      {delivery.status === "customer_confirmed" ? (
        <section className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-5">
          <p className="font-medium">
            Thank you, {delivery.customerNameRecorded}. Your {handoffName}{" "}
            confirmation has been recorded.
          </p>
          {delivery.customerRespondedAt ? (
            <p className="text-sm text-muted-foreground">
              Confirmed{" "}
              {new Date(delivery.customerRespondedAt).toLocaleString()}
            </p>
          ) : null}
          <Button variant="outline" onClick={() => window.print()}>
            <Printer />
            Print receipt
          </Button>
        </section>
      ) : delivery.status === "customer_issue" ? (
        <section className="space-y-2 rounded-xl border p-5">
          <p className="font-medium">Your {handoffName} issue was recorded.</p>
          <p className="text-sm text-muted-foreground">
            The carpet cleaning team will follow up. Contact them if you need
            further assistance.
          </p>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer />
            Print receipt
          </Button>
        </section>
      ) : delivery.status === "driver_completed" ? (
        <section className="space-y-4 rounded-xl border bg-card p-5">
          <p className="text-sm text-muted-foreground">
            {isPickup
              ? `The driver recorded collecting ${delivery.carpetCount} carpets. This does not confirm the handoff. Please review the receipt and confirm the collection.`
              : `The driver marked this order delivered. This does not confirm receipt. Please review the receipt and confirm you received all ${delivery.carpetCount} carpets.`}
          </p>
          <label className="block space-y-2 text-sm font-medium">
            Your name
            <Input
              maxLength={120}
              autoComplete="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="block space-y-2 text-sm font-medium">
            Note {`(required if reporting an issue)`}
            <Textarea
              maxLength={500}
              rows={3}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Optional confirmation note, or describe a delivery issue"
            />
          </label>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              className="flex-1"
              disabled={submitting || !name.trim()}
              onClick={() => void submit("confirmed")}
            >
              <Check />
              {isPickup ? "Confirm handoff" : "Confirm receipt"}
            </Button>
            <Button
              className="flex-1"
              variant="outline"
              disabled={submitting || !name.trim() || !note.trim()}
              onClick={() => void submit("issue")}
            >
              <TriangleAlert />
              Report an issue
            </Button>
          </div>
        </section>
      ) : (
        <p className="rounded-xl border p-4 text-sm text-muted-foreground">
          This {handoffName} is no longer awaiting customer confirmation.
        </p>
      )}
    </main>
  );
}
