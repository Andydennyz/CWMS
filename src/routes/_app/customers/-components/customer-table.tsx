import { Link } from "@tanstack/react-router";
import StatusBadge from "./status-badge.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table.tsx";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { CONTACT_CHANNELS, CUSTOMER_CATEGORIES } from "@/convex/shared/customers.ts";
import { formatDate } from "@/lib/format.ts";

export const OPTIONAL_COLUMNS = {
  category: "Category",
  email: "Email",
  channel: "Preferred channel",
  registered: "Registered",
} as const;

export type ColumnKey = keyof typeof OPTIONAL_COLUMNS;

function cell(customer: Doc<"customers">, column: ColumnKey) {
  switch (column) {
    case "category":
      return CUSTOMER_CATEGORIES[customer.category];
    case "email":
      return customer.email ?? "-";
    case "channel":
      return CONTACT_CHANNELS[customer.preferredChannel];
    case "registered":
      return formatDate(customer.registeredAt);
  }
}

export default function CustomerTable({
  customers,
  columns,
  selected,
  onSelectedChange,
}: {
  customers: Doc<"customers">[];
  columns: ColumnKey[];
  selected: Set<Id<"customers">>;
  /** Omitted when the person cannot run bulk actions. */
  onSelectedChange?: (next: Set<Id<"customers">>) => void;
}) {
  const allSelected = customers.length > 0 && customers.every((c) => selected.has(c._id));
  const toggle = (id: Id<"customers">, checked: boolean) => {
    const next = new Set(selected);
    if (checked) next.add(id);
    else next.delete(id);
    onSelectedChange?.(next);
  };

  return (
    <>
      <div className="hidden overflow-x-auto rounded-xl border bg-card md:block">
        <Table>
          <TableHeader>
            <TableRow>
              {onSelectedChange ? (
                <TableHead className="w-10">
                  <Checkbox
                    aria-label="Select all shown"
                    checked={allSelected}
                    onCheckedChange={(checked) =>
                      onSelectedChange(new Set(checked ? customers.slice(0, 100).map((c) => c._id) : []))
                    }
                  />
                </TableHead>
              ) : null}
              <TableHead>Customer</TableHead>
              <TableHead>Phone</TableHead>
              {columns.map((column) => (
                <TableHead key={column}>{OPTIONAL_COLUMNS[column]}</TableHead>
              ))}
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {customers.map((customer) => (
              <TableRow key={customer._id} data-state={selected.has(customer._id) ? "selected" : undefined}>
                {onSelectedChange ? (
                  <TableCell>
                    <Checkbox
                      aria-label={`Select ${customer.fullName}`}
                      checked={selected.has(customer._id)}
                      onCheckedChange={(checked) => toggle(customer._id, checked)}
                    />
                  </TableCell>
                ) : null}
                <TableCell>
                  <Link to="/customers/$customerId" params={{ customerId: customer._id }} className="block hover:underline">
                    <span className="font-medium">{customer.fullName}</span>
                    <span className="block font-mono text-xs text-muted-foreground">{customer.number}</span>
                  </Link>
                </TableCell>
                <TableCell className="font-mono text-sm">{customer.phone}</TableCell>
                {columns.map((column) => (
                  <TableCell key={column}>{cell(customer, column)}</TableCell>
                ))}
                <TableCell>
                  <StatusBadge status={customer.status} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="space-y-2 md:hidden">
        {customers.map((customer) => (
          <li key={customer._id}>
            <Link
              to="/customers/$customerId"
              params={{ customerId: customer._id }}
              className="flex items-center gap-3 rounded-xl border bg-card p-4"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{customer.fullName}</span>
                <span className="block font-mono text-xs text-muted-foreground">
                  {customer.number} · {customer.phone}
                </span>
              </span>
              <StatusBadge status={customer.status} />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
