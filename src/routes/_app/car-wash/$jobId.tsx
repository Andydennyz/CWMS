import { createFileRoute, Link, notFound, rootRouteId } from "@tanstack/react-router";
import type { FunctionReturnType } from "convex/server";
import { ArrowLeft, ReceiptText, Star } from "lucide-react";
import type { ReactNode } from "react";
import JobMoney from "./-components/job-money.tsx";
import JobWorkflow from "./-components/job-workflow.tsx";
import RequirePermission from "@/components/app/require-permission.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import AuditTimeline from "@/components/audit-timeline.tsx";
import PageHeader from "@/components/page-header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { api } from "@/convex/_generated/api.js";
import { sizeLabel } from "@/convex/shared/carWash.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { formatDateTime } from "@/lib/format.ts";

export const Route = createFileRoute("/_app/car-wash/$jobId")({
  head: () => ({ meta: [{ title: "Wash job" }] }),
  component: () => (
    <RequirePermission anyOf={["washes.view"]}>
      <JobPage />
    </RequirePermission>
  ),
});

type Data = NonNullable<FunctionReturnType<typeof api.washes.queries.get>>;

function JobPage() {
  const { jobId } = Route.useParams();
  const data = useAuthedQuery(api.washes.queries.get, { jobId });
  if (data === undefined) return <Skeleton className="h-96" />;
  if (data === null) throw notFound({ routeId: rootRouteId });
  return <JobView {...data} />;
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm break-words">{children || "-"}</dd>
    </div>
  );
}

function JobDetails({ job, sizes, branch }: Pick<Data, "job" | "sizes" | "branch">) {
  const { can } = useWorkspace();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-heading">Details</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-4 sm:grid-cols-2">
          <Detail label="Customer">
            {can("customers.view") ? (
              <Link
                to="/customers/$customerId"
                params={{ customerId: job.customerId }}
                className="text-primary hover:underline dark:text-chart-1"
              >
                {job.customerName}
              </Link>
            ) : (
              job.customerName
            )}
          </Detail>
          <Detail label="Phone">{job.customerPhone}</Detail>
          <Detail label="Vehicle">{job.vehicleLabel}</Detail>
          <Detail label="Size">{sizeLabel(sizes, job.size)}</Detail>
          <Detail label="Condition on arrival">{job.condition}</Detail>
          <Detail label="Instructions">{job.instructions}</Detail>
          <Detail label="Branch">{branch.name}</Detail>
          <Detail label="Arrived">{formatDateTime(job.arrivedAt)}</Detail>
          {job.collectedAt ? (
            <>
              <Detail label="Collected">
                {formatDateTime(job.collectedAt)} by {job.collectedByName}
              </Detail>
              <Detail label="Released by">{job.releasedByName}</Detail>
            </>
          ) : null}
          {job.rating ? (
            <Detail label="Rating">
              <span className="inline-flex items-center gap-1">
                <Star className="size-3.5 fill-chart-4 text-chart-4" />
                {job.rating} of 5 {job.ratingComment ? `· ${job.ratingComment}` : ""}
              </span>
            </Detail>
          ) : null}
        </dl>
      </CardContent>
    </Card>
  );
}

function JobView({ job, payments, history, stages, sizes, branch }: Data) {
  return (
    <div className="space-y-5">
      <Button variant="ghost" size="sm" nativeButton={false} render={<Link to="/car-wash" />}>
        <ArrowLeft />
        Queue
      </Button>
      <PageHeader
        eyebrow={job.number}
        title={job.plate}
        description={`${job.vehicleLabel} · ${job.customerName}`}
        actions={
          <Button
            variant="secondary"
            nativeButton={false}
            render={<Link to="/receipt/$jobId" params={{ jobId: job._id }} />}
          >
            <ReceiptText />
            {job.paidCents > 0 ? "Receipt" : "Print bill"}
          </Button>
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <JobWorkflow job={job} stages={stages} />
          <JobDetails job={job} sizes={sizes} branch={branch} />
          <Card>
            <CardHeader>
              <CardTitle className="font-heading">Job history</CardTitle>
            </CardHeader>
            <CardContent>
              <AuditTimeline entries={history} />
            </CardContent>
          </Card>
        </div>
        <JobMoney job={job} payments={payments} />
      </div>
    </div>
  );
}
