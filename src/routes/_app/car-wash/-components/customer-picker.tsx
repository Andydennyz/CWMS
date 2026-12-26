import { Search, UserRound } from "lucide-react";
import { useState } from "react";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import TextField from "@/components/form/text-field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useDebounce } from "@/hooks/use-debounce.ts";

export type CustomerChoice =
  | { kind: "none" }
  | { kind: "existing"; customerId: Id<"customers">; label: string }
  | { kind: "new"; fullName: string; phone: string };

function CustomerSearch({ onPick }: { onPick: (choice: CustomerChoice) => void }) {
  const { can } = useWorkspace();
  const [term, setTerm] = useState("");
  const [debounced] = useDebounce(term.trim(), 250);
  const results = useAuthedQuery(
    api.customers.queries.search,
    can("customers.view") && debounced.length >= 2 ? { term: debounced } : "skip",
  );

  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Find a customer"
            placeholder="Find by name or phone"
            className="pl-9"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
        </div>
        {can("customers.manage") ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() => onPick({ kind: "new", fullName: "", phone: "" })}
          >
            New customer
          </Button>
        ) : null}
      </div>
      {results ? (
        <ul className="max-h-48 divide-y overflow-y-auto rounded-lg border">
          {results.length === 0 ? (
            <li className="p-3 text-sm text-muted-foreground">No matching customer.</li>
          ) : (
            results.map((customer) => (
              <li key={customer._id}>
                <button
                  type="button"
                  className="flex w-full justify-between gap-3 p-3 text-left text-sm hover:bg-muted"
                  onClick={() =>
                    onPick({
                      kind: "existing",
                      customerId: customer._id,
                      label: `${customer.fullName} · ${customer.phone}`,
                    })
                  }
                >
                  <span className="truncate">{customer.fullName}</span>
                  <span className="font-mono text-xs text-muted-foreground">{customer.phone}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}

export default function CustomerPicker({
  value,
  onChange,
}: {
  value: CustomerChoice;
  onChange: (next: CustomerChoice) => void;
}) {
  if (value.kind === "none") return <CustomerSearch onPick={onChange} />;

  const change = (
    <Button type="button" size="sm" variant="ghost" onClick={() => onChange({ kind: "none" })}>
      Change
    </Button>
  );

  if (value.kind === "existing") {
    return (
      <div className="flex items-center gap-3 rounded-lg bg-accent p-3 text-accent-foreground">
        <UserRound className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{value.label}</span>
        {change}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Customer name"
          name="customer-name"
          placeholder="Jane Wanjiru"
          value={value.fullName}
          onChange={(e) => onChange({ ...value, fullName: e.target.value })}
        />
        <TextField
          label="Phone number"
          name="customer-phone"
          type="tel"
          placeholder="0712 345 678"
          value={value.phone}
          onChange={(e) => onChange({ ...value, phone: e.target.value })}
        />
      </div>
      {change}
    </div>
  );
}
