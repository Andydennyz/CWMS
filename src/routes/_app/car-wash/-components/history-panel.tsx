import { Link } from "@tanstack/react-router";
import { useConvexAuth, usePaginatedQuery } from "convex/react";
import { History } from "lucide-react";
import { useState } from "react";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import PaymentBadge from "@/components/payment-badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { api } from "@/convex/_generated/api.js";
import { useMoney } from "@/hooks/use-money.ts";
import { formatDateTime } from "@/lib/format.ts";

const STATUS_LABELS = { open: "In progress", collected: "Collected", cancelled: "Cancelled" };

export default function HistoryPanel() {
  const { branchId } = useWorkspace();
  const money = useMoney();
  const [owingOnly, setOwingOnly] = useState(false);
  const { isAuthenticated } = useConvexAuth();
  const { results, status, loadMore } = usePaginatedQuery(
    api.washes.queries.history,
    isAuthenticated ? { branchId, owingOnly } : "skip",
    { initialNumItems: 25 },
  );

  return (
    <div className="space-y-3">
      <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
        <Switch checked={owingOnly} onCheckedChange={setOwingOnly} />
        Only collected vehicles with money owing
      </label>
      {status === "LoadingFirstPage" ? (
        <Skeleton className="h-64" />
      ) : results.length === 0 && status === "Exhausted" ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <History />
            </EmptyMedia>
            <EmptyTitle>{owingOnly ? "Nothing is owed" : "No jobs yet"}</EmptyTitle>
            <EmptyDescription>
              {owingOnly ? "Every collected vehicle is paid up." : "Check in a vehicle to start the record."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {results.map((job) => (
            <li key={job._id}>
              <Link
                to="/car-wash/$jobId"
                params={{ jobId: job._id }}
                className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 p-4 hover:bg-muted md:grid-cols-[7rem_8rem_1fr_11rem_7rem_7rem]"
              >
                <span className="font-mono text-sm font-medium">{job.plate}</span>
                <span className="hidden font-mono text-xs text-muted-foreground md:block">{job.number}</span>
                <span className="col-span-2 truncate text-sm md:col-span-1">
                  {job.customerName} · {job.items.map((i) => i.name).join(", ")}
                </span>
                <span className="text-xs text-muted-foreground">
                  {formatDateTime(job.arrivedAt)} · {STATUS_LABELS[job.status]}
                </span>
                <span className="text-right font-mono text-sm">{money(job.totalCents)}</span>
                <span className="justify-self-end">
                  <PaymentBadge status={job.paymentStatus} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {status === "CanLoadMore" ? (
        <div className="flex justify-center">
          <Button variant="secondary" onClick={() => loadMore(25)}>
            Load more
          </Button>
        </div>
      ) : null}
    </div>
  );
}
