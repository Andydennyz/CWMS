import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Copy, Printer } from "lucide-react";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Input } from "@/components/ui/input.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useMoney } from "@/hooks/use-money.ts";
import { errorMessage } from "@/lib/errors.ts";
import CarpetTagPrintDialog from "./carpet-tag-print-dialog.tsx";

export default function OrderDetailDialog({
  orderId,
  onClose,
}: {
  orderId: Id<"carpetOrders"> | undefined;
  onClose: () => void;
}) {
  const [printingTags, setPrintingTags] = useState(false);
  const [issuedLink, setIssuedLink] = useState<{
    orderId: Id<"carpetOrders">;
    url: string;
    expiresAt: number;
  }>();
  const { can } = useWorkspace();
  const issueQuoteLink = useMutation(api.carpet.quotes.issueLink);
  const result = useAuthedQuery(
    api.carpet.queries.get,
    orderId ? { orderId } : "skip",
  );
  const workflow = useAuthedQuery(
    api.carpet.workflow.configuration,
    result ? { branchId: result.order.branchId } : "skip",
  );
  const money = useMoney();
  const activeIssuedLink =
    issuedLink?.orderId === orderId ? issuedLink : undefined;

  async function createQuoteLink() {
    if (!result) return;
    try {
      const { token, expiresAt } = await issueQuoteLink({
        orderId: result.order._id,
      });
      setIssuedLink({
        orderId: result.order._id,
        url: new URL(`/carpet-quote/${token}`, window.location.origin).href,
        expiresAt,
      });
      toast.success("Quote approval link created");
    } catch (error) {
      toast.error(errorMessage(error, "Could not create the approval link"));
    }
  }

  async function copyQuoteLink() {
    if (!activeIssuedLink) return;
    try {
      await navigator.clipboard.writeText(activeIssuedLink.url);
      toast.success("Approval link copied");
    } catch (error) {
      toast.error(errorMessage(error, "Could not copy the approval link"));
    }
  }

  const orderDialog = (
    <Dialog
      open={orderId !== undefined}
      onOpenChange={(open) => (open ? null : onClose())}
    >
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        {result === undefined ? (
          <Skeleton className="h-72" />
        ) : result ? (
          <>
            <DialogHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <DialogTitle className="font-heading">
                  <span className="font-mono">{result.order.number}</span>
                </DialogTitle>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPrintingTags(true)}
                >
                  <Printer />
                  Print QR tags
                </Button>
              </div>
              <p className="text-sm text-muted-foreground">
                {result.order.customerName} · {result.order.customerPhone}
              </p>
            </DialogHeader>
            <div className="grid gap-3 rounded-xl border p-4 text-sm sm:grid-cols-2">
              <p>
                <span className="text-muted-foreground">Pickup:</span>{" "}
                {result.order.pickupLocation} · {result.order.pickupDate}
              </p>
              <p>
                <span className="text-muted-foreground">Delivery:</span>{" "}
                {result.order.deliveryLocation}
              </p>
              <p>
                <span className="text-muted-foreground">
                  Expected completion:
                </span>{" "}
                {result.order.expectedCompletionDate}
              </p>
              <p>
                <span className="text-muted-foreground">Registered by:</span>{" "}
                {result.order.createdByName}
              </p>
              {result.order.instructions ? (
                <p className="sm:col-span-2">
                  <span className="text-muted-foreground">Instructions:</span>{" "}
                  {result.order.instructions}
                </p>
              ) : null}
            </div>
            <div className="space-y-3">
              <h3 className="font-heading font-semibold">Tracked carpets</h3>
              {result.carpets.map((carpet) => (
                <div
                  key={carpet._id}
                  className="space-y-2 rounded-xl border bg-card p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-medium">{carpet.description}</p>
                      <p className="font-mono text-sm text-primary">
                        {carpet.trackingNumber}
                      </p>
                    </div>
                    <p className="font-mono font-semibold">
                      {money(carpet.totalCents)}
                    </p>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {carpet.category} · {carpet.cleaningMethod} ·{" "}
                    {carpet.length} × {carpet.width} {carpet.unit} (
                    {carpet.areaSquareMeters.toFixed(2)} m²)
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Current stage:{" "}
                    {workflow?.stages.find(
                      (stage) => stage.key === (carpet.stageKey ?? "received"),
                    )?.name ??
                      carpet.stageName ??
                      "Received"}
                  </p>
                  <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      Cleaning: {money(carpet.cleaningPriceCents)} at{" "}
                      {money(carpet.rateCentsPerSquareMeter)}/m²
                    </span>
                    {carpet.extras.length ? (
                      <span>
                        {carpet.extras
                          .map(
                            (extra) =>
                              `${extra.name}: ${money(extra.priceCents)}`,
                          )
                          .join(" · ")}
                      </span>
                    ) : null}
                  </div>
                  {carpet.condition ? (
                    <p className="text-sm">Condition: {carpet.condition}</p>
                  ) : null}
                </div>
              ))}
            </div>
            <div className="space-y-2 border-t pt-4 text-sm">
              <div className="flex justify-between">
                <span>Carpets and extras</span>
                <span className="font-mono">
                  {money(result.order.itemsSubtotalCents)}
                </span>
              </div>
              {result.order.minimumOrderAdjustmentCents > 0 ? (
                <div className="flex justify-between">
                  <span>Minimum order adjustment</span>
                  <span className="font-mono">
                    {money(result.order.minimumOrderAdjustmentCents)}
                  </span>
                </div>
              ) : null}
              {result.order.transportFeeCents > 0 ? (
                <div className="flex justify-between">
                  <span>Transport</span>
                  <span className="font-mono">
                    {money(result.order.transportFeeCents)}
                  </span>
                </div>
              ) : null}
              {result.order.discountCents > 0 ? (
                <div className="flex justify-between text-muted-foreground">
                  <span>
                    Discount
                    {result.order.discountReason
                      ? ` · ${result.order.discountReason}`
                      : ""}
                  </span>
                  <span className="font-mono">
                    −{money(result.order.discountCents)}
                  </span>
                </div>
              ) : null}
              <div className="flex justify-between border-t pt-2 font-semibold">
                <span>Quotation total</span>
                <span className="font-mono">
                  {money(result.order.totalCents)}
                </span>
              </div>
            </div>
            <section className="space-y-3 rounded-xl border p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-heading font-semibold">Quote approval</h3>
                <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium">
                  {
                    {
                      not_shared: "Not shared",
                      pending: "Awaiting response",
                      approved: "Approved",
                      declined: "Declined",
                    }[result.order.quoteStatus ?? "not_shared"]
                  }
                </span>
              </div>
              {result.order.quoteRespondedAt ? (
                <p className="text-sm text-muted-foreground">
                  Responded{" "}
                  {new Date(result.order.quoteRespondedAt).toLocaleString()}
                  {result.order.quoteResponseNote
                    ? ` · ${result.order.quoteResponseNote}`
                    : ""}
                </p>
              ) : null}
              {can("carpets.quotes") &&
              result.order.quoteStatus !== "approved" ? (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    Create a secure link that expires after seven days. Copy and
                    share it with the customer.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void createQuoteLink()}
                  >
                    {result.order.quoteStatus === "pending"
                      ? "Regenerate approval link"
                      : "Create approval link"}
                  </Button>
                  {activeIssuedLink ? (
                    <div className="space-y-2">
                      <div className="flex gap-2">
                        <Input
                          readOnly
                          value={activeIssuedLink.url}
                          onFocus={(event) => event.currentTarget.select()}
                          aria-label="Customer quote approval link"
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => void copyQuoteLink()}
                        >
                          <Copy />
                          Copy
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Expires{" "}
                        {new Date(activeIssuedLink.expiresAt).toLocaleString()}
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </section>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Order not found.</p>
        )}
      </DialogContent>
    </Dialog>
  );

  return (
    <>
      {orderDialog}
      <CarpetTagPrintDialog
        open={printingTags}
        onOpenChange={setPrintingTags}
        orderNumber={result?.order.number ?? ""}
        carpets={result?.carpets ?? []}
      />
    </>
  );
}
