import { usePaginatedQuery } from "convex/react";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useDebounce } from "@/hooks/use-debounce.ts";
import { useMoney } from "@/hooks/use-money.ts";

export default function OrdersPanel({
  branchId,
  initialTag,
  selectedOrderId,
  onSelectOrder,
}: {
  branchId: Id<"branches"> | undefined;
  initialTag?: string;
  selectedOrderId: Id<"carpetOrders"> | undefined;
  onSelectOrder: (id: Id<"carpetOrders">) => void;
}) {
  const money = useMoney();
  const [term, setTerm] = useState(initialTag ?? "");
  const trimmedTerm = term.trim();
  const [debouncedTerm] = useDebounce(trimmedTerm, 250);
  const result = useAuthedQuery(
    api.carpet.queries.find,
    debouncedTerm.length >= 4 ? { term: debouncedTerm } : "skip",
  );
  const pagination = usePaginatedQuery(
    api.carpet.queries.list,
    branchId ? { branchId } : {},
    { initialNumItems: 20 },
  );

  useEffect(() => {
    if (initialTag && debouncedTerm === initialTag && result) {
      onSelectOrder(result.order._id);
    }
  }, [debouncedTerm, initialTag, onSelectOrder, result]);

  if (pagination.status === "LoadingFirstPage") {
    return <Skeleton className="h-64" />;
  }

  return (
    <div className="space-y-4">
      <div className="relative max-w-lg">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          aria-label="Find carpet order or tracking number"
          className="pl-9"
          placeholder="Find by order number or carpet tag"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
        />
      </div>
      {trimmedTerm.length >= 4 ? (
        <div className="rounded-xl border bg-card p-4">
          {trimmedTerm !== debouncedTerm || result === undefined ? (
            <p className="text-sm text-muted-foreground">
              Searching tracking numbers…
            </p>
          ) : result ? (
            <button
              type="button"
              className="flex w-full flex-wrap items-center justify-between gap-3 text-left"
              onClick={() => onSelectOrder(result.order._id)}
            >
              <span>
                <span className="font-mono font-semibold">
                  {result.order.number}
                </span>
                <span className="ml-3 text-muted-foreground">
                  {result.order.customerName}
                </span>
              </span>
              <span className="text-sm text-muted-foreground">
                {result.carpets.length} tracked carpet
                {result.carpets.length === 1 ? "" : "s"} ·{" "}
                {money(result.order.totalCents)}
              </span>
            </button>
          ) : (
            <p className="text-sm text-muted-foreground">
              No order or carpet tag matches “{trimmedTerm}”.
            </p>
          )}
        </div>
      ) : null}
      {pagination.results.length === 0 ? (
        <Empty className="min-h-64">
          <EmptyHeader>
            <EmptyTitle>No carpet orders yet</EmptyTitle>
            <EmptyDescription>
              New orders will appear here with their quote totals and individual
              tracking numbers.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Carpets</TableHead>
                <TableHead>Pickup</TableHead>
                <TableHead>Current stage</TableHead>
                <TableHead>Quote approval</TableHead>
                <TableHead className="text-right">Quote total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagination.results.map((order) => (
                <TableRow
                  key={order._id}
                  className={
                    selectedOrderId === order._id ? "bg-muted/50" : undefined
                  }
                >
                  <TableCell>
                    <button
                      type="button"
                      className="font-mono font-semibold text-primary hover:underline"
                      onClick={() => onSelectOrder(order._id)}
                    >
                      {order.number}
                    </button>
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{order.customerName}</div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {order.customerPhone}
                    </div>
                  </TableCell>
                  <TableCell>{order.carpetCount}</TableCell>
                  <TableCell>{order.pickupDate}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {order.stageSummary.map((stage) => (
                        <Badge key={stage.name} variant="secondary">
                          {stage.name} · {stage.count}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        order.quoteStatus === "approved"
                          ? "default"
                          : "secondary"
                      }
                    >
                      {
                        {
                          not_shared: "Not shared",
                          pending: "Awaiting response",
                          approved: "Approved",
                          declined: "Declined",
                        }[order.quoteStatus ?? "not_shared"]
                      }
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {money(order.totalCents)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {pagination.status === "CanLoadMore" ? (
            <div className="flex justify-center border-t p-3">
              <Button
                variant="secondary"
                onClick={() => pagination.loadMore(20)}
              >
                Load more orders
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
