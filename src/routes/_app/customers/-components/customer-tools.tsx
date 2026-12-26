import { useMutation } from "convex/react";
import { Columns3, Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { OPTIONAL_COLUMNS, type ColumnKey } from "./customer-table.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import { Button } from "@/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel";
import { CUSTOMER_CATEGORIES, CUSTOMER_STATUSES } from "@/convex/shared/customers.ts";
import { businessDay } from "@/convex/shared/time.ts";
import { downloadCsv, toCsv } from "@/lib/csv.ts";
import { errorMessage } from "@/lib/errors.ts";

function customersCsv(customers: Doc<"customers">[]) {
  return toCsv(
    ["Customer ID", "Name", "Phone", "Alternative phone", "Email", "Address", "Category", "Status", "Registered"],
    customers.map((c) => [
      c.number,
      c.fullName,
      c.phone,
      c.altPhone ?? "",
      c.email ?? "",
      c.address ?? "",
      CUSTOMER_CATEGORIES[c.category],
      CUSTOMER_STATUSES[c.status],
      c.registeredAt,
    ]),
  );
}

export function ColumnMenu({
  columns,
  onChange,
}: {
  columns: ColumnKey[];
  onChange: (columns: ColumnKey[]) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="secondary" className="hidden md:inline-flex" />}>
        <Columns3 />
        Columns
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {(Object.keys(OPTIONAL_COLUMNS) as ColumnKey[]).map((key) => (
          <DropdownMenuCheckboxItem
            key={key}
            checked={columns.includes(key)}
            onCheckedChange={(checked) =>
              onChange(checked ? [...columns, key] : columns.filter((c) => c !== key))
            }
          >
            {OPTIONAL_COLUMNS[key]}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ExportButton() {
  const { can } = useWorkspace();
  const exportPage = useMutation(api.customers.mutations.exportPage);
  const [busy, setBusy] = useState(false);
  if (!can("customers.export")) return null;

  const run = async () => {
    setBusy(true);
    try {
      const all: Doc<"customers">[] = [];
      let cursor: string | null = null;
      let isDone = false;
      while (!isDone) {
        const result: { page: Doc<"customers">[]; isDone: boolean; continueCursor: string } =
          await exportPage({ paginationOpts: { numItems: 500, cursor } });
        all.push(...result.page);
        isDone = result.isDone;
        cursor = result.continueCursor;
      }
      downloadCsv(`customers-${businessDay(new Date())}.csv`, customersCsv(all));
      toast.success(`Exported ${all.length} customers`);
    } catch (error) {
      toast.error(errorMessage(error, "Export failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button variant="secondary" onClick={run} disabled={busy}>
      {busy ? <Spinner /> : <Download />}
      Export CSV
    </Button>
  );
}
