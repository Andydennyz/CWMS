import { createFileRoute } from "@tanstack/react-router";
import { useConvexAuth, useMutation, usePaginatedQuery } from "convex/react";
import { Search, UserPlus, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import CustomerDialog from "./-components/customer-dialog.tsx";
import CustomerTable, { type ColumnKey } from "./-components/customer-table.tsx";
import { ColumnMenu, ExportButton } from "./-components/customer-tools.tsx";
import RequirePermission from "@/components/app/require-permission.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import SelectField from "@/components/form/select-field.tsx";
import PageHeader from "@/components/page-header.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import {
  CUSTOMER_CATEGORIES,
  CUSTOMER_STATUSES,
  type CustomerCategory,
  type CustomerStatus,
} from "@/convex/shared/customers.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useDebounce } from "@/hooks/use-debounce.ts";
import { errorMessage } from "@/lib/errors.ts";

const SORTS = { newest: "Newest first", oldest: "Oldest first", name: "Name A to Z" };

export const Route = createFileRoute("/_app/customers/")({
  validateSearch: z.object({
    q: z.string().optional().catch(undefined),
    category: z
      .enum(["individual", "corporate", "fleet", "residential", "commercial", "vip", "walk_in"])
      .optional()
      .catch(undefined),
    status: z.enum(["active", "inactive", "blocked"]).optional().catch(undefined),
    sort: z.enum(["newest", "oldest", "name"]).optional().catch(undefined),
    new: z.boolean().optional().catch(undefined),
  }),
  head: () => ({ meta: [{ title: "Customers" }] }),
  component: () => (
    <RequirePermission anyOf={["customers.view"]}>
      <CustomersPage />
    </RequirePermission>
  ),
});

function CustomersPage() {
  const { can } = useWorkspace();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [columns, setColumns] = useState<ColumnKey[]>(["category", "registered"]);
  const setDialog = (open: boolean) =>
    void navigate({ search: (s) => ({ ...s, new: open || undefined }) });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="CRM"
        title="Customers"
        description="One shared register for every branch and both divisions."
        actions={
          <>
            <ColumnMenu columns={columns} onChange={setColumns} />
            <ExportButton />
            {can("customers.manage") ? (
              <Button onClick={() => setDialog(true)}>
                <UserPlus />
                New customer
              </Button>
            ) : null}
          </>
        }
      />
      <Filters />
      {(search.q?.trim().length ?? 0) >= 2 ? (
        <SearchResults columns={columns} />
      ) : (
        <CustomerList columns={columns} onNew={() => setDialog(true)} />
      )}
      <CustomerDialog
        open={search.new === true && can("customers.manage")}
        onOpenChange={setDialog}
        onSaved={(customerId) =>
          void navigate({ to: "/customers/$customerId", params: { customerId } })
        }
      />
    </div>
  );
}

function Filters() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const set = (patch: Partial<typeof search>) =>
    void navigate({ search: (s) => ({ ...s, ...patch }), replace: true });
  const searching = (search.q?.trim().length ?? 0) >= 2;

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
      <div className="relative min-w-52 flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          aria-label="Search by name, phone or customer ID"
          placeholder="Name, phone or customer ID"
          className="pl-9"
          value={search.q ?? ""}
          onChange={(e) => set({ q: e.target.value || undefined })}
        />
      </div>
      <SelectField
        label="Category"
        hideLabel
        disabled={searching}
        className="sm:w-44"
        value={search.category ?? "all"}
        options={{ all: "All categories", ...CUSTOMER_CATEGORIES }}
        onChange={(v) => set({ category: v === "all" ? undefined : (v as CustomerCategory) })}
      />
      <SelectField
        label="Status"
        hideLabel
        disabled={searching}
        className="sm:w-40"
        value={search.status ?? "all"}
        options={{ all: "All statuses", ...CUSTOMER_STATUSES }}
        onChange={(v) => set({ status: v === "all" ? undefined : (v as CustomerStatus) })}
      />
      <SelectField
        label="Sort"
        hideLabel
        disabled={searching}
        className="sm:w-40"
        value={search.sort ?? "newest"}
        options={SORTS}
        onChange={(v) => set({ sort: v as keyof typeof SORTS })}
      />
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-2">
      {[0, 1, 2, 3, 4].map((key) => (
        <Skeleton key={key} className="h-14" />
      ))}
    </div>
  );
}

function SearchResults({ columns }: { columns: ColumnKey[] }) {
  const { q = "" } = Route.useSearch();
  const [term] = useDebounce(q.trim(), 250);
  const results = useAuthedQuery(api.customers.queries.search, { term });
  if (!results) return <ListSkeleton />;
  if (results.length === 0) {
    return <p className="py-10 text-center text-muted-foreground">No customer matches that search.</p>;
  }
  // Keyed so a new search never carries hidden rows into a bulk action.
  return <SelectableTable key={term} customers={results} columns={columns} />;
}

function CustomerList({ columns, onNew }: { columns: ColumnKey[]; onNew: () => void }) {
  const { can } = useWorkspace();
  const { category, status, sort = "newest" } = Route.useSearch();
  const { isAuthenticated } = useConvexAuth();
  const { results, status: page, loadMore } = usePaginatedQuery(
    api.customers.queries.list,
    isAuthenticated ? { category, status, sort } : "skip",
    { initialNumItems: 25 },
  );

  if (page === "LoadingFirstPage") return <ListSkeleton />;
  if (page === "Exhausted" && results.length === 0) {
    const filtered = category !== undefined || status !== undefined;
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Users />
          </EmptyMedia>
          <EmptyTitle>{filtered ? "No matching customers" : "No customers yet"}</EmptyTitle>
          <EmptyDescription>
            {filtered ? "Try a different filter." : "Register your first customer to get started."}
          </EmptyDescription>
        </EmptyHeader>
        {!filtered && can("customers.manage") ? (
          <EmptyContent>
            <Button size="sm" onClick={onNew}>
              New customer
            </Button>
          </EmptyContent>
        ) : null}
      </Empty>
    );
  }
  return (
    <div className="space-y-4">
      <SelectableTable
        key={`${category}:${status}:${sort}`}
        customers={results}
        columns={columns}
      />
      {page === "CanLoadMore" ? (
        <div className="flex justify-center">
          <Button variant="secondary" onClick={() => loadMore(25)}>
            Load more
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function SelectableTable({
  customers,
  columns,
}: {
  customers: Doc<"customers">[];
  columns: ColumnKey[];
}) {
  const { can } = useWorkspace();
  const setStatus = useMutation(api.customers.mutations.setStatus);
  const [selected, setSelected] = useState(new Set<Id<"customers">>());

  const apply = async (status: CustomerStatus) => {
    try {
      const count = await setStatus({ customerIds: [...selected], status });
      toast.success(`Updated ${count} customers`);
      setSelected(new Set());
    } catch (error) {
      toast.error(errorMessage(error, "Could not update customers"));
    }
  };

  return (
    <div className="space-y-3">
      {selected.size > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-accent p-3 text-accent-foreground">
          <span className="mr-auto text-sm font-medium">{selected.size} selected</span>
          {Object.entries(CUSTOMER_STATUSES).map(([key, label]) => (
            <Button key={key} size="sm" variant="secondary" onClick={() => void apply(key as CustomerStatus)}>
              Mark {label.toLowerCase()}
            </Button>
          ))}
        </div>
      ) : null}
      <CustomerTable
        customers={customers}
        columns={columns}
        selected={selected}
        onSelectedChange={can("customers.manage") ? setSelected : undefined}
      />
    </div>
  );
}
