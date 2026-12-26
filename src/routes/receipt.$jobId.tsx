import { createFileRoute, Link, notFound, rootRouteId } from "@tanstack/react-router";
import type { FunctionReturnType } from "convex/server";
import { ArrowLeft, Printer } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { api } from "@/convex/_generated/api.js";
import { PAYMENT_METHODS } from "@/convex/shared/carWash.ts";
import { formatMoney } from "@/convex/shared/money.ts";
import { useAuth } from "@/hooks/use-auth.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { formatDateTime } from "@/lib/format.ts";

// Outside the workspace layout so that printing gives the receipt and nothing else.
export const Route = createFileRoute("/receipt/$jobId")({
  head: () => ({ meta: [{ title: "Receipt" }, { name: "robots", content: "noindex" }] }),
  component: ReceiptPage,
});

type Data = NonNullable<FunctionReturnType<typeof api.washes.queries.get>>;

function ReceiptPage() {
  const { user } = useAuth();
  if (!user) {
    return (
      <div className="mx-auto max-w-xs space-y-4 p-8 text-center">
        <p>Sign in to view this receipt.</p>
        <SignInButton />
      </div>
    );
  }
  return <ReceiptLoader />;
}

function ReceiptLoader() {
  const { jobId } = Route.useParams();
  const data = useAuthedQuery(api.washes.queries.get, { jobId });
  if (data === undefined) return <Skeleton className="mx-auto mt-10 h-96 w-[80mm]" />;
  if (data === null) throw notFound({ routeId: rootRouteId });

  return (
    <div className="flex min-h-screen flex-col items-center gap-4 p-4 print:p-0">
      <div className="flex w-[80mm] justify-between gap-2 print:hidden">
        <Button
          variant="secondary"
          nativeButton={false}
          render={<Link to="/car-wash/$jobId" params={{ jobId }} />}
        >
          <ArrowLeft />
          Back to job
        </Button>
        <Button onClick={() => window.print()}>
          <Printer />
          Print
        </Button>
      </div>
      <Receipt {...data} />
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={bold ? "flex justify-between gap-2 font-bold" : "flex justify-between gap-2"}>
      <span className="min-w-0 break-words">{label}</span>
      <span className="whitespace-nowrap">{value}</span>
    </div>
  );
}

const Rule = () => <div className="border-t border-dashed border-black/50" />;

/** 80mm thermal layout. Paper is white in both colour modes. */
function Receipt({ job, payments, branch, business }: Data) {
  const money = (cents: number) => formatMoney(cents, business.currency);
  const posted = payments.filter((p) => p.status === "posted");
  const balance = job.totalCents - job.paidCents;

  return (
    <article className="w-[80mm] space-y-2 bg-white p-4 font-mono text-xs text-black shadow-lg print:shadow-none">
      <header className="text-center">
        <p className="text-sm font-bold">{business.name}</p>
        <p>{branch.name}</p>
        <p>{branch.address ?? business.address}</p>
        <p>{branch.phone ?? business.phone}</p>
        <p className="pt-2 font-bold uppercase">
          {job.status === "cancelled" ? "Cancelled" : posted.length > 0 ? "Receipt" : "Bill, not yet paid"}
        </p>
      </header>
      <Rule />
      <Row label="Job" value={job.number} />
      <Row label="Date" value={formatDateTime(job.collectedAt ?? job.arrivedAt)} />
      <Row label="Vehicle" value={job.plate} />
      <Row label="Customer" value={job.customerName} />
      {job.attendantName ? <Row label="Attendant" value={job.attendantName} /> : null}
      <Rule />
      {job.items.map((item) => (
        <Row key={item.serviceId} label={item.name} value={money(item.priceCents)} />
      ))}
      {job.discountCents > 0 ? <Row label="Discount" value={`-${money(job.discountCents)}`} /> : null}
      <Rule />
      <Row label="TOTAL" value={money(job.totalCents)} bold />
      {posted.map((payment) => (
        <div key={payment._id}>
          <Row label={`Paid, ${PAYMENT_METHODS[payment.method]}`} value={money(payment.amountCents)} />
          <p className="text-[10px]">
            {payment.number} {payment.reference ?? ""}
          </p>
        </div>
      ))}
      <Row label={balance > 0 && job.creditReason ? "Balance on credit" : "Balance"} value={money(balance)} bold />
      <Rule />
      <footer className="space-y-1 text-center">
        {job.releasedByName ? <p>Released by {job.releasedByName}</p> : null}
        <p>Thank you</p>
        <p className="text-[10px]">Not a KRA eTIMS tax invoice.</p>
      </footer>
    </article>
  );
}
