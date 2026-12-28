import { createFileRoute, Link } from "@tanstack/react-router";
import type { FunctionReturnType } from "convex/server";
import { UserPlus, Users } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import WashFigures from "./-components/wash-figures.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import SelectField from "@/components/form/select-field.tsx";
import PageHeader from "@/components/page-header.tsx";
import StatCard from "@/components/stat-card.tsx";
import TrendChart from "@/components/trend-chart.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { api } from "@/convex/_generated/api.js";
import { CUSTOMER_CATEGORIES } from "@/convex/shared/customers.ts";
import { businessDay, isDay } from "@/convex/shared/time.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import {
  isRangePreset,
  RANGE_PRESETS,
  resolveRange,
} from "@/lib/date-range.ts";
import { formatDate } from "@/lib/format.ts";

const daySchema = z.string().refine(isDay).optional().catch(undefined);

export const Route = createFileRoute("/_app/overview/")({
  validateSearch: z.object({
    range: z
      .enum(["today", "yesterday", "7d", "30d", "90d", "custom"])
      .optional()
      .catch(undefined),
    from: daySchema,
    to: daySchema,
  }),
  head: () => ({ meta: [{ title: "Overview" }] }),
  component: OverviewPage,
});

type Overview = FunctionReturnType<typeof api.dashboard.overview>;

function OverviewPage() {
  const { can, employee } = useWorkspace();
  if (!can("dashboard.view")) {
    return (
      <PageHeader
        title={`Welcome, ${employee.fullName}`}
        description={
          can("washes.view")
            ? "Open the queue to see today's vehicles."
            : "Screens for your daily tasks will appear here as they are released."
        }
        actions={
          can("washes.view") ? (
            <Button render={<Link to="/car-wash" />} nativeButton={false}>
              Open car wash queue
            </Button>
          ) : null
        }
      />
    );
  }
  return <Dashboard />;
}

function RangeFilter({ from, to }: { from: string; to: string }) {
  const { range = "30d" } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <>
      <SelectField
        label="Date range"
        hideLabel
        className="w-40"
        value={range}
        options={RANGE_PRESETS}
        onChange={(value) => {
          if (isRangePreset(value)) void navigate({ search: { range: value } });
        }}
      />
      {range === "custom" ? (
        <div className="flex items-center gap-2">
          <Input
            type="date"
            aria-label="From date"
            value={from}
            onChange={(e) =>
              void navigate({
                search: (s) => ({ ...s, from: e.target.value || undefined }),
              })
            }
          />
          <Input
            type="date"
            aria-label="To date"
            value={to}
            onChange={(e) =>
              void navigate({
                search: (s) => ({ ...s, to: e.target.value || undefined }),
              })
            }
          />
        </div>
      ) : null}
    </>
  );
}

function Dashboard() {
  const { branchId, can } = useWorkspace();
  const search = Route.useSearch();
  const { from, to } = resolveRange(
    search.range ?? "30d",
    businessDay(new Date()),
    search,
  );
  const fresh = useAuthedQuery(api.dashboard.overview, { branchId, from, to });
  // Keep the last figures on screen while a new filter loads.
  const [last, setLast] = useState<Overview>();
  if (fresh !== undefined && fresh !== last) setLast(fresh);
  const data = fresh ?? last;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Live"
        title="Overview"
        description="Figures come straight from your records and update as they change."
        actions={
          <>
            <RangeFilter from={from} to={to} />
            {can("customers.manage") ? (
              <Button
                render={<Link to="/customers" search={{ new: true }} />}
                nativeButton={false}
              >
                <UserPlus />
                New customer
              </Button>
            ) : null}
          </>
        }
      />
      {data ? <Figures data={data} /> : <FiguresSkeleton />}
      <p className="text-xs text-muted-foreground">
        Figures use the selected branch and date range. Operational, customer,
        and financial detail is available in the corresponding modules.
      </p>
    </div>
  );
}

function Figures({ data }: { data: Overview }) {
  const change = data.newCustomers - data.previousNewCustomers;
  const mixBase = Math.max(data.totalCustomers, 1);
  const count = (value: number) => value.toLocaleString("en-KE");
  return (
    <div className="overview-stagger space-y-5">
      <WashFigures wash={data.wash} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Total customers"
          value={count(data.totalCustomers)}
          note="All time"
        />
        <StatCard
          label="New customers"
          value={count(data.newCustomers)}
          note={`${change >= 0 ? "+" : ""}${change} vs the previous period`}
        />
        <StatCard
          label="Active employees"
          value={count(data.activeStaff)}
          note="Current"
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="overview-panel lg:col-span-2">
          <CardHeader>
            <CardTitle className="font-heading">Customer acquisition</CardTitle>
          </CardHeader>
          <CardContent>
            <TrendChart
              label="New customers"
              data={data.trend.map((row) => ({
                day: row.day,
                value: row.count,
              }))}
            />
          </CardContent>
        </Card>
        <Card className="overview-panel">
          <CardHeader>
            <CardTitle className="font-heading">Customer mix</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {Object.entries(CUSTOMER_CATEGORIES).map(([key, label]) => {
              const count =
                data.categories.find((c) => c.category === key)?.count ?? 0;
              return (
                <div key={key} className="space-y-1">
                  <div className="flex justify-between text-sm">
                    <span>{label}</span>
                    <span className="font-mono text-muted-foreground">
                      {count}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-linear-to-r from-chart-1 to-chart-2"
                      style={{ width: `${(count / mixBase) * 100}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
      <RecentCustomers customers={data.recent} />
    </div>
  );
}

function RecentCustomers({ customers }: { customers: Overview["recent"] }) {
  const { can } = useWorkspace();
  if (!can("customers.view")) return null;
  return (
    <Card className="overview-panel">
      <CardHeader>
        <CardTitle className="font-heading">Recent registrations</CardTitle>
      </CardHeader>
      <CardContent>
        {customers.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Users />
              </EmptyMedia>
              <EmptyTitle>No customers yet</EmptyTitle>
              <EmptyDescription>
                New registrations will show up here.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="divide-y">
            {customers.map((customer) => (
              <li key={customer._id}>
                <Link
                  to="/customers/$customerId"
                  params={{ customerId: customer._id }}
                  className="flex items-center gap-3 py-3 hover:text-primary dark:hover:text-chart-1"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {customer.fullName}
                    </span>
                    <span className="block font-mono text-xs text-muted-foreground">
                      {customer.number} · {customer.phone}
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {formatDate(customer.registeredAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function FiguresSkeleton() {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((key) => (
          <Skeleton key={key} className="h-32" />
        ))}
      </div>
      <Skeleton className="h-80" />
    </>
  );
}
