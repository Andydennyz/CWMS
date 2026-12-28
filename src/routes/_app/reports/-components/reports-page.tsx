import { Children, useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  Download,
  FileSpreadsheet,
  Printer,
  RotateCcw,
  UsersRound,
} from "lucide-react";
import PageHeader from "@/components/page-header.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table.tsx";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart.tsx";
import { api } from "@/convex/_generated/api.js";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import { businessDay, rangeLength } from "@/convex/shared/time.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useMoney } from "@/hooks/use-money.ts";
import { downloadCsv, toCsv } from "@/lib/csv.ts";
import { downloadExcel, toExcelXml, type SpreadsheetRow } from "@/lib/excel.ts";
import { formatDay } from "@/lib/format.ts";

type ReportWorkspace = FunctionReturnType<typeof api.reports.workspace>;
type FinanceWorkspace = FunctionReturnType<typeof api.finance.workspace>;

const today = businessDay(new Date());
const firstOfMonth = `${today.slice(0, 7)}-01`;
const chartConfig = {
  arrived: { label: "Arrived", color: "var(--chart-1)" },
  completed: { label: "Completed", color: "var(--chart-2)" },
} satisfies ChartConfig;

function exportRows(
  report: ReportWorkspace,
  finance: FinanceWorkspace | undefined,
): SpreadsheetRow[] {
  const rows: SpreadsheetRow[] = [["Section", "Metric", "Value", "Details"]];
  rows.push(
    ["Throughput", "Jobs arrived", report.throughput.arrived, ""],
    ["Throughput", "Jobs completed", report.throughput.completed, ""],
    [
      "Throughput",
      "Average waiting time (minutes)",
      report.throughput.averageWaitMinutes,
      "",
    ],
    ["Throughput", "Delayed jobs", report.throughput.delayed, ""],
    [
      "Customers",
      "Customers with activity",
      report.retention.activeCustomers,
      "",
    ],
    ["Customers", "Repeat customers", report.retention.repeatCustomers, ""],
    [
      "Customers",
      "Repeat customer rate (%)",
      report.retention.repeatRatePercent,
      "",
    ],
    ["Customers", "New registrations", report.retention.newCustomers, ""],
  );
  for (const row of report.throughput.daily) {
    rows.push([
      "Daily throughput",
      row.day,
      row.arrived,
      `Completed: ${row.completed}`,
    ]);
  }
  for (const customer of report.retention.topCustomers) {
    rows.push([
      "Customer activity",
      customer.customerName,
      customer.visits,
      customer.customerId,
    ]);
  }
  for (const employee of report.staff) {
    rows.push([
      "Staff productivity",
      employee.employeeName,
      employee.washJobs + employee.carpetStageChanges,
      `Wash jobs: ${employee.washJobs}; carpet stage changes: ${employee.carpetStageChanges}; average minutes: ${employee.averageMinutes}; rating: ${employee.averageRating ?? "N/A"}`,
    ]);
  }
  for (const movement of report.stock) {
    rows.push([
      "Stock movement",
      movement.productName,
      movement.quantityChange,
      `${movement.type}; ${movement.movements} movements`,
    ]);
  }
  if (finance) {
    rows.push(
      [
        "Revenue and profit",
        "Gross income (cents)",
        finance.summary.grossIncomeCents,
        "",
      ],
      [
        "Revenue and profit",
        "Refunds (cents)",
        finance.summary.refundsCents,
        "",
      ],
      [
        "Revenue and profit",
        "Expenses (cents)",
        finance.summary.expenseCents,
        "",
      ],
      [
        "Revenue and profit",
        "Net profit (cents)",
        finance.summary.netProfitCents,
        "",
      ],
    );
  }
  return rows;
}

function Metric({
  label,
  value,
  note,
  icon,
}: {
  label: string;
  value: string | number;
  note?: string;
  icon?: ReactNode;
}) {
  return (
    <Card>
      <CardContent className="gap-1">
        <p className="flex items-center justify-between text-sm text-muted-foreground">
          {label}
          {icon}
        </p>
        <p className="text-2xl font-semibold">{value}</p>
        {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      </CardContent>
    </Card>
  );
}

function ReportTable({
  headers,
  empty,
  children,
}: {
  headers: string[];
  empty: string;
  children: ReactNode;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {headers.map((header) => (
            <TableHead key={header}>{header}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {Children.count(children) ? (
          children
        ) : (
          <TableRow>
            <TableCell
              colSpan={headers.length}
              className="py-6 text-center text-muted-foreground"
            >
              {empty}
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}

export default function ReportsPage() {
  const { can, branchId, branches, employee } = useWorkspace();
  const activeBranchId: Id<"branches"> | undefined =
    branchId ??
    employee.branchId ??
    branches.find((branch) => branch.active)?._id;
  const [from, setFrom] = useState(firstOfMonth);
  const [to, setTo] = useState(today);
  const money = useMoney();
  const validRange = from <= to && rangeLength(from, to) <= 366;
  const queryArgs =
    activeBranchId && validRange && can("reports.view")
      ? { branchId: activeBranchId, from, to }
      : "skip";
  const report = useAuthedQuery(api.reports.workspace, queryArgs);
  const finance = useAuthedQuery(
    api.finance.workspace,
    can("reports.view") && can("finance.view") && activeBranchId && validRange
      ? { branchId: activeBranchId, from, to }
      : "skip",
  );

  if (!can("reports.view")) {
    return (
      <div className="space-y-5">
        <PageHeader title="Reports" />
        <p className="text-sm text-muted-foreground">
          Your role does not have access to reports.
        </p>
      </div>
    );
  }

  if (!activeBranchId) {
    return (
      <div className="space-y-5">
        <PageHeader title="Reports" />
        <p className="text-sm text-muted-foreground">
          Add or select an active branch to continue.
        </p>
      </div>
    );
  }

  const canExport = Boolean(report && (!can("finance.view") || finance));
  const csvRows =
    canExport && report
      ? exportRows(report, finance).map((row) => row.map(String))
      : [];
  const fileName = `reports-${from}-to-${to}`;
  const exportActions =
    canExport && report ? (
      <>
        <Button
          variant="outline"
          className="print:hidden"
          onClick={() =>
            downloadCsv(`${fileName}.csv`, toCsv(csvRows[0], csvRows.slice(1)))
          }
        >
          <Download />
          CSV
        </Button>
        <Button
          variant="outline"
          className="print:hidden"
          onClick={() =>
            downloadExcel(
              `${fileName}.xml`,
              toExcelXml(exportRows(report, finance)),
            )
          }
        >
          <FileSpreadsheet />
          Excel XML
        </Button>
        <Button
          variant="outline"
          className="print:hidden"
          onClick={() => window.print()}
        >
          <Printer />
          PDF / Print
        </Button>
      </>
    ) : null;

  if (!validRange) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Business intelligence" title="Reports" />
        <p className="text-sm text-destructive">
          Choose a valid date range of up to 366 days.
        </p>
        <div className="flex flex-wrap gap-3">
          <label className="grid gap-1 text-sm">
            From
            <Input
              type="date"
              value={from}
              max={to}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm">
            To
            <Input
              type="date"
              value={to}
              min={from}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
          <Button
            variant="outline"
            className="mt-auto"
            onClick={() => {
              setFrom(firstOfMonth);
              setTo(today);
            }}
          >
            <RotateCcw />
            This month
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 print:space-y-3">
      <PageHeader
        eyebrow={report?.branch.name ?? "Business intelligence"}
        title="Reports"
        description="Track service throughput, returning customers, team productivity and stock movement."
        actions={exportActions}
      />

      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <label className="grid gap-1 text-sm">
          From
          <Input
            type="date"
            value={from}
            max={to}
            onChange={(event) => setFrom(event.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          To
          <Input
            type="date"
            value={to}
            min={from}
            onChange={(event) => setTo(event.target.value)}
          />
        </label>
        <Button
          variant="outline"
          onClick={() => {
            setFrom(firstOfMonth);
            setTo(today);
          }}
        >
          <RotateCcw />
          This month
        </Button>
      </div>

      {!report ? (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">
            Loading reports…
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric
              label="Wash jobs arrived"
              value={report.throughput.arrived}
            />
            <Metric
              label="Wash jobs completed"
              value={report.throughput.completed}
            />
            <Metric
              label="Average wait"
              value={`${report.throughput.averageWaitMinutes} min`}
              note="Arrival to wash start"
            />
            <Metric
              label="Delayed jobs"
              value={report.throughput.delayed}
              note="Waiting over 15 minutes"
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Throughput and delays</CardTitle>
              <CardDescription>
                Daily wash arrivals and completions in the selected range.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ChartContainer config={chartConfig} className="h-72 w-full">
                <BarChart
                  data={report.throughput.daily}
                  margin={{ left: 0, right: 8, top: 8 }}
                >
                  <CartesianGrid vertical={false} />
                  <XAxis
                    dataKey="day"
                    tickFormatter={formatDay}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={24}
                  />
                  <YAxis
                    allowDecimals={false}
                    width={36}
                    tickLine={false}
                    axisLine={false}
                  />
                  <ChartTooltip
                    content={
                      <ChartTooltipContent
                        labelFormatter={(_, items) =>
                          formatDay(String(items[0]?.payload?.day ?? ""))
                        }
                      />
                    }
                  />
                  <Bar
                    dataKey="arrived"
                    fill="var(--color-arrived)"
                    radius={3}
                  />
                  <Bar
                    dataKey="completed"
                    fill="var(--color-completed)"
                    radius={3}
                  />
                </BarChart>
              </ChartContainer>
            </CardContent>
          </Card>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Customers and retention</CardTitle>
                <CardDescription>
                  Recorded customer interactions during this report period.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="mb-4 grid grid-cols-3 gap-3">
                  <Metric
                    label="With activity"
                    value={report.retention.activeCustomers}
                  />
                  <Metric
                    label="Repeat"
                    value={report.retention.repeatCustomers}
                    icon={<UsersRound className="size-4" />}
                  />
                  <Metric
                    label="Repeat rate"
                    value={`${report.retention.repeatRatePercent}%`}
                  />
                </div>
                <p className="mb-2 text-sm text-muted-foreground">
                  New customer registrations: {report.retention.newCustomers}
                </p>
                <ReportTable
                  headers={["Customer", "Visits"]}
                  empty="No customer activity in this range."
                >
                  {report.retention.topCustomers.slice(0, 8).map((customer) => (
                    <TableRow key={customer.customerId}>
                      <TableCell>{customer.customerName}</TableCell>
                      <TableCell>{customer.visits}</TableCell>
                    </TableRow>
                  ))}
                </ReportTable>
              </CardContent>
            </Card>

            {can("finance.view") ? (
              <Card>
                <CardHeader>
                  <CardTitle>Revenue and profit</CardTitle>
                  <CardDescription>
                    Cash-basis figures from the Finance ledger.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {finance ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Metric
                        label="Gross income"
                        value={money(finance.summary.grossIncomeCents)}
                      />
                      <Metric
                        label="Refunds"
                        value={money(finance.summary.refundsCents)}
                      />
                      <Metric
                        label="Expenses"
                        value={money(finance.summary.expenseCents)}
                      />
                      <Metric
                        label="Net profit"
                        value={money(finance.summary.netProfitCents)}
                      />
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Loading financial totals…
                    </p>
                  )}
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardHeader>
                  <CardTitle>Revenue and profit</CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">
                  Finance figures are hidden because your role does not have
                  Finance access.
                </CardContent>
              </Card>
            )}
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Staff productivity</CardTitle>
                <CardDescription>
                  Released wash jobs and recorded carpet stage changes.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ReportTable
                  headers={[
                    "Employee",
                    "Wash jobs",
                    "Carpet stages",
                    "Avg. minutes",
                    "Rating",
                  ]}
                  empty="No staff activity in this range."
                >
                  {report.staff.slice(0, 100).map((row) => (
                    <TableRow key={row.employeeId}>
                      <TableCell>{row.employeeName}</TableCell>
                      <TableCell>{row.washJobs}</TableCell>
                      <TableCell>{row.carpetStageChanges}</TableCell>
                      <TableCell>{row.averageMinutes || "—"}</TableCell>
                      <TableCell>{row.averageRating ?? "—"}</TableCell>
                    </TableRow>
                  ))}
                </ReportTable>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Stock movement</CardTitle>
                <CardDescription>
                  Net quantity change and movement count by item and type.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ReportTable
                  headers={["Item", "Type", "Movements", "Net quantity"]}
                  empty="No stock movements in this range."
                >
                  {report.stock.slice(0, 100).map((row) => (
                    <TableRow key={`${row.productName}-${row.type}`}>
                      <TableCell>{row.productName}</TableCell>
                      <TableCell className="capitalize">
                        {row.type.replaceAll("_", " ")}
                      </TableCell>
                      <TableCell>{row.movements}</TableCell>
                      <TableCell>
                        {row.quantityChange.toLocaleString()}
                      </TableCell>
                    </TableRow>
                  ))}
                </ReportTable>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Delayed wash jobs</CardTitle>
              <CardDescription>
                Open jobs still waiting to start more than 15 minutes after
                arrival.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ReportTable
                headers={["Job", "Customer", "Arrived", "Current stage"]}
                empty="No delayed jobs."
              >
                {report.throughput.delayedJobs.slice(0, 100).map((job) => (
                  <TableRow key={job.number}>
                    <TableCell>{job.number}</TableCell>
                    <TableCell>{job.customerName}</TableCell>
                    <TableCell>
                      {new Date(job.arrivedAt).toLocaleString()}
                    </TableCell>
                    <TableCell>{job.stage}</TableCell>
                  </TableRow>
                ))}
              </ReportTable>
            </CardContent>
          </Card>

          {Object.values(report.truncation).some(Boolean) ? (
            <p className="text-sm text-amber-700 dark:text-amber-300">
              Some detail lists were capped at 3,000 records. Narrow the date
              range for complete detail.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
