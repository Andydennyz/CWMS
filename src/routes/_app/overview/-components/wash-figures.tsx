import { Link } from "@tanstack/react-router";
import type { FunctionReturnType } from "convex/server";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import StatCard from "@/components/stat-card.tsx";
import TrendChart from "@/components/trend-chart.tsx";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
import { api } from "@/convex/_generated/api.js";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useMoney } from "@/hooks/use-money.ts";

type Wash = FunctionReturnType<typeof api.dashboard.overview>["wash"];

/** What is happening on the forecourt right now. */
function LivePanel() {
  const { branchId } = useWorkspace();
  const data = useAuthedQuery(api.washes.queries.queue, { branchId });
  if (!data) return null;
  const count = (stages: string[]) =>
    data.jobs.filter((job) => stages.includes(job.stage)).length;
  const freeBays = data.bays.filter(
    (bay) => !bay.jobId && !bay.maintenance,
  ).length;
  const rows = [
    ["Waiting", count(["checked_in", "waiting", "assigned"])],
    ["Being washed", count(["washing", "detailing"])],
    ["In inspection", count(["inspection"])],
    ["Ready for collection", count(["ready", "completed"])],
    ["Free bays", `${freeBays} of ${data.bays.length}`],
  ] as const;

  return (
    <Card className="overview-panel">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="font-heading">Right now</CardTitle>
        <Link
          to="/car-wash"
          className="text-sm text-primary hover:underline dark:text-chart-1"
        >
          Open queue
        </Link>
      </CardHeader>
      <CardContent>
        <dl className="divide-y">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between py-2 text-sm">
              <dt>{label}</dt>
              <dd className="font-mono">{value}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

export default function WashFigures({ wash }: { wash: Wash }) {
  const { can } = useWorkspace();
  const money = useMoney();
  const change = wash.revenueCents - wash.previousRevenueCents;

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Car wash takings"
          value={money(wash.revenueCents)}
          note={`${change >= 0 ? "+" : "-"}${money(Math.abs(change))} vs the previous period`}
        />
        <StatCard
          label="Taken today"
          value={money(wash.todayRevenueCents)}
          note="Payments received"
        />
        <StatCard
          label="Vehicles checked in"
          value={wash.checkedIn.toLocaleString("en-KE")}
          note={`${wash.completed.toLocaleString("en-KE")} released in this period`}
        />
        <StatCard
          label="Outstanding balances"
          value={money(wash.owingCents)}
          note="Collected, not yet paid"
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card
          className={`overview-panel ${can("washes.view") ? "lg:col-span-2" : "lg:col-span-3"}`}
        >
          <CardHeader>
            <CardTitle className="font-heading">
              Car wash takings by day
            </CardTitle>
          </CardHeader>
          <CardContent>
            <TrendChart
              label="Takings"
              color="var(--chart-2)"
              data={wash.trend.map((row) => ({
                day: row.day,
                value: row.revenueCents / 100,
              }))}
            />
          </CardContent>
        </Card>
        {can("washes.view") ? <LivePanel /> : null}
      </div>
    </>
  );
}
