import { Link } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArrowRight, CarFront, Droplets, Wrench } from "lucide-react";
import { useState } from "react";
import StageBadge from "./stage-badge.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import PaymentBadge from "@/components/payment-badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel";
import { advanceTarget, type Stage } from "@/convex/shared/carWash.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useMoney } from "@/hooks/use-money.ts";
import { useNow } from "@/hooks/use-now.ts";
import { formatDuration } from "@/lib/format.ts";
import { runAction } from "@/lib/run-action.ts";
import { cn } from "@/lib/utils.ts";

type Queue = FunctionReturnType<typeof api.washes.queries.queue>;

function BayStrip({ bays }: { bays: Queue["bays"] }) {
  if (bays.length === 0) return null;
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6" aria-label="Washing bays">
      {bays.map((bay) => {
        const state = bay.maintenance ? "maintenance" : bay.jobId ? "occupied" : "free";
        const Icon = state === "maintenance" ? Wrench : state === "occupied" ? CarFront : Droplets;
        const body = (
          <>
            <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="truncate">{bay.name}</span>
              <Icon className="size-3.5 shrink-0" />
            </span>
            <span className="block truncate font-mono text-sm">
              {state === "maintenance" ? "Maintenance" : (bay.plate ?? (state === "free" ? "Free" : "In use"))}
            </span>
          </>
        );
        const box = cn(
          "block h-full space-y-1 rounded-lg border p-3",
          state === "free" && "border-dashed",
          state === "occupied" && "border-primary bg-accent",
          state === "maintenance" && "bg-muted",
        );
        return (
          <li key={bay._id}>
            {bay.jobId ? (
              <Link to="/car-wash/$jobId" params={{ jobId: bay.jobId }} className={box}>
                {body}
              </Link>
            ) : (
              <div className={box}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function JobCard({ job, stages, now }: { job: Doc<"washJobs">; stages: Stage[]; now: number }) {
  const { can, employee } = useWorkspace();
  const money = useMoney();
  const setStage = useMutation(api.washes.jobs.setStage);
  const [busy, setBusy] = useState(false);
  const target = advanceTarget(stages, job.stage);
  const mayMove =
    can("washes.operate") || (can("washes.perform") && job.attendantId === employee._id);
  const minutes = ((job.passedAt ? Date.parse(job.passedAt) : now) - Date.parse(job.arrivedAt)) / 60_000;

  const advance = async (stage: Stage) => {
    setBusy(true);
    await runAction(
      () => setStage({ jobId: job._id, stage: stage.key }),
      `${job.plate} moved to ${stage.label}`,
      "Could not move the job",
    );
    setBusy(false);
  };

  return (
    <Card className="py-0">
      <CardContent className="flex h-full flex-col gap-3 p-4">
        <Link to="/car-wash/$jobId" params={{ jobId: job._id }} className="block space-y-2">
          <span className="flex items-start justify-between gap-2">
            <span className="font-mono text-lg font-medium">{job.plate}</span>
            <StageBadge stages={stages} stage={job.stage} />
          </span>
          <span className="block truncate text-sm">
            {job.vehicleLabel} · {job.customerName}
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {job.items.map((item) => item.name).join(", ")}
          </span>
          <span className="grid grid-cols-3 gap-2 text-xs">
            {[
              ["Attendant", job.attendantName ?? "-"],
              ["Bay", job.bayName ?? "-"],
              [job.passedAt ? "Took" : "Waiting", formatDuration(minutes)],
            ].map(([label, value]) => (
              <span key={label} className="min-w-0">
                <span className="block text-muted-foreground">{label}</span>
                <span className="block truncate">{value}</span>
              </span>
            ))}
          </span>
        </Link>
        <div className="mt-auto flex items-center justify-between gap-2 border-t pt-3">
          <PaymentBadge status={job.paymentStatus} />
          <span className="font-mono text-sm">{money(job.totalCents)}</span>
        </div>
        {target && mayMove ? (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void advance(target)}>
            Move to {target.label}
            <ArrowRight />
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            nativeButton={false}
            render={<Link to="/car-wash/$jobId" params={{ jobId: job._id }} />}
          >
            Open job
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export default function QueueBoard() {
  const { branchId, employee, can } = useWorkspace();
  const data = useAuthedQuery(api.washes.queries.queue, { branchId });
  const [filter, setFilter] = useState("all");
  const now = useNow();

  if (!data) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((key) => (
          <Skeleton key={key} className="h-56" />
        ))}
      </div>
    );
  }

  const mine = data.jobs.filter((job) => job.attendantId === employee._id);
  const chips = [
    { key: "all", label: "All", count: data.jobs.length },
    ...(can("washes.perform") ? [{ key: "mine", label: "My jobs", count: mine.length }] : []),
    ...data.stages
      .filter((s) => s.enabled && s.key !== "collected")
      .map((s) => ({
        key: s.key,
        label: s.label,
        count: data.jobs.filter((job) => job.stage === s.key).length,
      })),
  ];
  const shown =
    filter === "all"
      ? data.jobs
      : filter === "mine"
        ? mine
        : data.jobs.filter((job) => job.stage === filter);

  return (
    <div className="space-y-4">
      <BayStrip bays={data.bays} />
      <div className="flex gap-2 overflow-x-auto pb-1">
        {chips.map((chip) => (
          <Button
            key={chip.key}
            size="sm"
            variant={filter === chip.key ? "default" : "secondary"}
            aria-pressed={filter === chip.key}
            onClick={() => setFilter(chip.key)}
          >
            {chip.label}
            <span className="font-mono opacity-70">{chip.count}</span>
          </Button>
        ))}
      </div>
      {shown.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CarFront />
            </EmptyMedia>
            <EmptyTitle>{data.jobs.length === 0 ? "The queue is empty" : "Nothing at this stage"}</EmptyTitle>
            <EmptyDescription>
              {data.jobs.length === 0
                ? "Vehicles appear here as soon as they are checked in."
                : "Pick another stage to see other vehicles."}
            </EmptyDescription>
          </EmptyHeader>
          {data.jobs.length === 0 && can("washes.operate") ? (
            <EmptyContent>
              <Button size="sm" nativeButton={false} render={<Link to="/car-wash/check-in" />}>
                Check in a vehicle
              </Button>
            </EmptyContent>
          ) : null}
        </Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((job) => (
            <JobCard key={job._id} job={job} stages={data.stages} now={now} />
          ))}
        </div>
      )}
    </div>
  );
}
