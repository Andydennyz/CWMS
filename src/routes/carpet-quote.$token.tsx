import { useMutation, useQuery } from "convex/react";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { api } from "@/convex/_generated/api.js";
import { formatMoney } from "@/convex/shared/money.ts";
import { useNow } from "@/hooks/use-now.ts";
import { errorMessage } from "@/lib/errors.ts";

export const Route = createFileRoute("/carpet-quote/$token")({
  head: () => ({
    meta: [
      { title: "Carpet cleaning quote" },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: CarpetQuotePage,
});

function CarpetQuotePage() {
  const { token } = Route.useParams();
  const quote = useQuery(api.carpet.quotes.getPublic, { token });
  const respond = useMutation(api.carpet.quotes.respondPublic);
  const now = useNow();
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>();

  if (quote === undefined) {
    return <Skeleton className="mx-auto mt-12 h-96 max-w-xl" />;
  }
  if (!quote) {
    return (
      <main className="mx-auto max-w-xl p-5 pt-12">
        <h1 className="font-heading text-2xl font-semibold">
          Quote link unavailable
        </h1>
        <p className="mt-3 text-muted-foreground">
          This link is invalid. Please contact the carpet cleaning team for a
          new approval link.
        </p>
      </main>
    );
  }

  const expired =
    quote.quoteStatus === "pending" &&
    quote.quoteExpiresAt !== undefined &&
    quote.quoteExpiresAt <= now;
  const canRespond = quote.quoteStatus === "pending" && !expired;

  async function submitDecision(decision: "approved" | "declined") {
    setSubmitting(true);
    setError(undefined);
    try {
      await respond({
        token,
        decision,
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
          Carpet cleaning quote
        </p>
        <h1 className="font-heading text-3xl font-semibold">
          Review your quote
        </h1>
        <p className="text-muted-foreground">
          Order {quote.number} · Prepared for {quote.customerName}
        </p>
      </header>

      <section className="space-y-4 rounded-xl border bg-card p-5">
        <h2 className="font-heading text-lg font-semibold">Carpets</h2>
        {quote.carpets.map((carpet) => (
          <div
            key={carpet.trackingNumber}
            className="flex flex-wrap justify-between gap-3 border-b pb-3 last:border-0"
          >
            <div>
              <p className="font-medium">{carpet.description}</p>
              <p className="text-sm text-muted-foreground">
                {carpet.category} · {carpet.cleaningMethod}
              </p>
            </div>
            <p className="font-mono">
              {formatMoney(carpet.totalCents, quote.currency)}
            </p>
          </div>
        ))}
        <div className="space-y-2 border-t pt-3 text-sm">
          <div className="flex justify-between">
            <span>Carpets and charges</span>
            <span>{formatMoney(quote.itemsSubtotalCents, quote.currency)}</span>
          </div>
          {quote.minimumOrderAdjustmentCents > 0 ? (
            <div className="flex justify-between">
              <span>Minimum order adjustment</span>
              <span>
                {formatMoney(quote.minimumOrderAdjustmentCents, quote.currency)}
              </span>
            </div>
          ) : null}
          {quote.transportFeeCents > 0 ? (
            <div className="flex justify-between">
              <span>Transport</span>
              <span>
                {formatMoney(quote.transportFeeCents, quote.currency)}
              </span>
            </div>
          ) : null}
          {quote.discountCents > 0 ? (
            <div className="flex justify-between">
              <span>
                Discount
                {quote.discountReason ? ` · ${quote.discountReason}` : ""}
              </span>
              <span>−{formatMoney(quote.discountCents, quote.currency)}</span>
            </div>
          ) : null}
          <div className="flex justify-between border-t pt-3 text-base font-semibold">
            <span>Total</span>
            <span>{formatMoney(quote.totalCents, quote.currency)}</span>
          </div>
        </div>
      </section>

      {expired ? (
        <p className="rounded-xl border p-4 text-sm text-muted-foreground">
          This approval link has expired. Contact the carpet cleaning team to
          request a new one.
        </p>
      ) : quote.quoteStatus === "approved" ? (
        <p className="rounded-xl border border-primary/30 bg-primary/5 p-4">
          Thank you. You approved this quote.
        </p>
      ) : quote.quoteStatus === "declined" ? (
        <p className="rounded-xl border p-4">
          You declined this quote.
          {quote.quoteResponseNote ? ` Note: ${quote.quoteResponseNote}` : ""}
        </p>
      ) : canRespond ? (
        <section className="space-y-3 rounded-xl border bg-card p-5">
          <label className="block space-y-2 text-sm font-medium">
            Note (optional)
            <Textarea
              maxLength={500}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Add a note for the carpet cleaning team"
              rows={3}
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
              disabled={submitting}
              onClick={() => void submitDecision("approved")}
            >
              <Check />
              Approve quote
            </Button>
            <Button
              className="flex-1"
              variant="outline"
              disabled={submitting}
              onClick={() => void submitDecision("declined")}
            >
              <X />
              Decline quote
            </Button>
          </div>
        </section>
      ) : (
        <p className="rounded-xl border p-4 text-sm text-muted-foreground">
          This quote is not awaiting a response.
        </p>
      )}
    </main>
  );
}
