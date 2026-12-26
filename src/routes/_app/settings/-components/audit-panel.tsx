import { useConvexAuth, usePaginatedQuery } from "convex/react";
import { ScrollText } from "lucide-react";
import AuditTimeline from "@/components/audit-timeline.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { api } from "@/convex/_generated/api.js";

export default function AuditPanel() {
  const { isAuthenticated } = useConvexAuth();
  const { results, status, loadMore } = usePaginatedQuery(
    api.admin.audit.list,
    isAuthenticated ? {} : "skip",
    { initialNumItems: 30 },
  );
  if (status === "LoadingFirstPage") return <Skeleton className="h-96" />;
  if (status === "Exhausted" && results.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ScrollText />
          </EmptyMedia>
          <EmptyTitle>Nothing recorded yet</EmptyTitle>
          <EmptyDescription>Changes to records will be listed here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className="space-y-4 rounded-xl border bg-card p-5">
      <AuditTimeline entries={results} />
      {status === "CanLoadMore" ? (
        <Button variant="secondary" onClick={() => loadMore(30)}>
          Load more
        </Button>
      ) : null}
    </div>
  );
}
