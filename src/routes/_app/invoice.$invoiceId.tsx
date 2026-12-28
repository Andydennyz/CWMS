import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import RequirePermission from "@/components/app/require-permission.tsx";
import PageHeader from "@/components/page-header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel";
import { BILLING_PAYMENT_METHODS } from "@/convex/shared/billing.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useMoney } from "@/hooks/use-money.ts";

export const Route = createFileRoute("/_app/invoice/$invoiceId")({
  head: () => ({ meta: [{ title: "Invoice receipt" }] }),
  component: () => (
    <RequirePermission anyOf={["pos.view"]}>
      <InvoiceReceipt />
    </RequirePermission>
  ),
});

function InvoiceReceipt() {
  const { invoiceId: rawInvoiceId } = Route.useParams();
  const invoiceId = rawInvoiceId as Id<"billingInvoices">;
  const invoice = useAuthedQuery(api.billing.getInvoice, { invoiceId });
  const settings = useAuthedQuery(api.billing.settings, {});
  const money = useMoney();
  const [paper, setPaper] = useState<"A4" | "80mm">("A4");

  if (invoice === undefined || settings === undefined) {
    return (
      <p className="p-6 text-sm text-muted-foreground">Loading receipt…</p>
    );
  }
  if (!invoice) {
    return (
      <div className="space-y-4">
        <PageHeader title="Invoice not found" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <style>{`
        @media print {
          @page { size: ${paper === "A4" ? "A4 portrait" : "80mm auto"}; margin: ${paper === "A4" ? "12mm" : "4mm"}; }
          body * { visibility: hidden !important; }
          #invoice-print, #invoice-print * { visibility: visible !important; }
          #invoice-print { position: absolute; inset: 0 auto auto 0; width: ${paper === "A4" ? "100%" : "72mm"}; max-width: none; box-shadow: none !important; border: 0 !important; padding: 0 !important; }
          .print-hidden { display: none !important; }
        }
      `}</style>
      <div className="print-hidden flex flex-wrap items-end justify-between gap-3">
        <PageHeader
          title="Invoice receipt"
          description={`${invoice.number} · Choose a paper size and print.`}
        />
        <div className="flex gap-2">
          <Button
            variant={paper === "A4" ? "default" : "outline"}
            onClick={() => setPaper("A4")}
          >
            A4
          </Button>
          <Button
            variant={paper === "80mm" ? "default" : "outline"}
            onClick={() => setPaper("80mm")}
          >
            80mm
          </Button>
          <Button onClick={() => window.print()}>Print</Button>
        </div>
      </div>
      <Card
        id="invoice-print"
        className={`mx-auto w-full ${paper === "A4" ? "max-w-3xl" : "max-w-[72mm]"} p-6 print:p-0`}
      >
        <CardContent className="space-y-4 p-0">
          <header className="space-y-2 text-center">
            {settings.logoUrl ? (
              <img
                src={settings.logoUrl}
                alt="Business logo"
                className="mx-auto max-h-20 max-w-48 object-contain"
              />
            ) : null}
            <h1 className="text-xl font-semibold">{invoice.number}</h1>
            <p className="text-sm text-muted-foreground">
              {invoice.division.replaceAll("_", " ")} ·{" "}
              {new Date(invoice.createdAt).toLocaleString()}
            </p>
          </header>
          <div className="border-y py-3 text-sm">
            <p>
              <strong>Customer:</strong> {invoice.customerName}
            </p>
            {invoice.customerPhone ? (
              <p>
                <strong>Phone:</strong> {invoice.customerPhone}
              </p>
            ) : null}
            <p>
              <strong>Cashier:</strong> {invoice.createdByName}
            </p>
            {invoice.dueDate ? (
              <p>
                <strong>Due:</strong> {invoice.dueDate}
              </p>
            ) : null}
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="py-2">Item</th>
                <th className="py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {invoice.items.map((item, index) => (
                <tr
                  key={`${item.name}-${index}`}
                  className="border-b align-top"
                >
                  <td className="py-2 pr-2">
                    {item.quantity} × {item.name}
                    {item.discountCents > 0 ? (
                      <span className="block text-xs">
                        Discount: -{money(item.discountCents)}
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 text-right">
                    {money(item.lineTotalCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between">
              <dt>Subtotal</dt>
              <dd>{money(invoice.subtotalCents)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Discount</dt>
              <dd>-{money(invoice.discountCents)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>{invoice.taxName}</dt>
              <dd>{money(invoice.taxCents)}</dd>
            </div>
            <div className="flex justify-between border-t pt-2 font-semibold">
              <dt>Total</dt>
              <dd>{money(invoice.totalCents)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Paid</dt>
              <dd>{money(invoice.paidCents)}</dd>
            </div>
            {invoice.creditedCents > 0 ? (
              <div className="flex justify-between">
                <dt>Credit notes</dt>
                <dd>-{money(invoice.creditedCents)}</dd>
              </div>
            ) : null}
            {invoice.refundedCents > 0 ? (
              <div className="flex justify-between">
                <dt>Refunds</dt>
                <dd>-{money(invoice.refundedCents)}</dd>
              </div>
            ) : null}
            <div className="flex justify-between font-semibold">
              <dt>Balance due</dt>
              <dd>{money(invoice.balanceCents)}</dd>
            </div>
          </dl>
          {invoice.payments.length ? (
            <div className="space-y-1 border-t pt-3 text-xs">
              <p className="font-semibold">Payments</p>
              {invoice.payments.map((payment) => (
                <p key={payment._id}>
                  {BILLING_PAYMENT_METHODS[payment.method]}{" "}
                  {payment.reference ?? ""} · {money(payment.amountCents)}
                </p>
              ))}
            </div>
          ) : null}
          {invoice.creditNotes.length ? (
            <div className="space-y-1 border-t pt-3 text-xs">
              <p className="font-semibold">Credit notes</p>
              {invoice.creditNotes.map((note) => (
                <p key={note._id}>
                  {note.number} · {money(note.amountCents)} · {note.reason}
                </p>
              ))}
            </div>
          ) : null}
          <footer className="border-t pt-3 text-center text-xs text-muted-foreground">
            {settings.receiptFooter}
          </footer>
        </CardContent>
      </Card>
    </div>
  );
}
