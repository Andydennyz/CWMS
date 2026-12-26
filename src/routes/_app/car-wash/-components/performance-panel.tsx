import { Star, Trophy } from "lucide-react";
import { useState } from "react";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import SelectField from "@/components/form/select-field.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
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
import { businessDay } from "@/convex/shared/time.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useMoney } from "@/hooks/use-money.ts";
import { isRangePreset, RANGE_PRESETS, resolveRange, type RangePreset } from "@/lib/date-range.ts";
import { formatDuration } from "@/lib/format.ts";

const PRESETS = Object.fromEntries(
  Object.entries(RANGE_PRESETS).filter(([key]) => key !== "custom"),
);

export default function PerformancePanel() {
  const { branchId } = useWorkspace();
  const money = useMoney();
  const [preset, setPreset] = useState<RangePreset>("30d");
  const range = resolveRange(preset, businessDay(new Date()));
  const data = useAuthedQuery(api.washes.queries.performance, { branchId, ...range });

  return (
    <div className="space-y-3">
      <SelectField
        label="Period"
        hideLabel
        className="w-44"
        value={preset}
        options={PRESETS}
        onChange={(value) => {
          if (isRangePreset(value)) setPreset(value);
        }}
      />
      {!data ? (
        <Skeleton className="h-48" />
      ) : data.rows.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Trophy />
            </EmptyMedia>
            <EmptyTitle>No completed work in this period</EmptyTitle>
            <EmptyDescription>Jobs count once the vehicle is released to the customer.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Attendant</TableHead>
                <TableHead className="text-right">Vehicles</TableHead>
                <TableHead className="text-right">Average time</TableHead>
                <TableHead className="text-right">Rating</TableHead>
                <TableHead className="text-right">Commission</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map((row) => (
                <TableRow key={row.employeeId}>
                  <TableCell className="font-medium">{row.name}</TableCell>
                  <TableCell className="text-right font-mono">{row.jobs}</TableCell>
                  <TableCell className="text-right font-mono">
                    {row.timedJobs ? formatDuration(row.minutes / row.timedJobs) : "-"}
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {row.ratingCount ? (
                      <span className="inline-flex items-center gap-1">
                        <Star className="size-3 fill-chart-4 text-chart-4" />
                        {(row.ratingSum / row.ratingCount).toFixed(1)}
                      </span>
                    ) : (
                      "-"
                    )}
                  </TableCell>
                  <TableCell className="text-right font-mono">{money(row.commissionCents)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        {data && !data.everyone ? "You see your own work only. " : ""}
        Commission is fixed at the moment a vehicle is released.
        {data?.truncated ? " This period has too many jobs to total; choose a shorter one." : ""}
      </p>
    </div>
  );
}
