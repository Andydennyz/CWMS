import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Car, Search } from "lucide-react";
import { useWorkspace } from "./workspace-context.ts";
import { Button } from "@/components/ui/button.tsx";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command.tsx";
import { api } from "@/convex/_generated/api.js";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useDebounce } from "@/hooks/use-debounce.ts";

export default function GlobalSearch() {
  const { can } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [debounced] = useDebounce(term.trim(), 250);
  const navigate = useNavigate();
  const ready = open && debounced.length >= 2;
  const customers = useAuthedQuery(
    api.customers.queries.search,
    ready && can("customers.view") ? { term: debounced } : "skip",
  );
  const washes = useAuthedQuery(
    api.washes.queries.lookup,
    ready && can("washes.view") ? { term: debounced } : "skip",
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const go = (navigation: () => Promise<void>) => {
    setOpen(false);
    setTerm("");
    void navigation();
  };

  const searching =
    (can("customers.view") && customers === undefined) ||
    (can("washes.view") && washes === undefined);
  const hint =
    debounced.length < 2
      ? "Type a name, phone, registration number, customer ID or job number."
      : searching
        ? "Searching..."
        : "Nothing matches.";

  return (
    <>
      <Button
        variant="secondary"
        onClick={() => setOpen(true)}
        aria-label="Search"
        className="justify-start text-muted-foreground md:w-64"
      >
        <Search />
        <span className="hidden md:inline">Search</span>
        <kbd className="ml-auto hidden font-mono text-xs md:inline">Ctrl K</kbd>
      </Button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Search"
        description="Find a customer, vehicle or wash job"
      >
        {/* The server does the matching, so cmdk must not filter again. */}
        <Command shouldFilter={false}>
          <CommandInput
            value={term}
            onValueChange={setTerm}
            placeholder="Jane, 0712 345 678, KDA 123A or WSH-00001"
          />
          <CommandList>
            <CommandEmpty>{hint}</CommandEmpty>
            {washes?.job || (washes && washes.vehicles.length > 0) ? (
              <CommandGroup heading="Car wash">
                {washes.job ? (
                  <CommandItem
                    value={washes.job._id}
                    onSelect={() => {
                      const jobId = washes.job?._id;
                      if (jobId) go(() => navigate({ to: "/car-wash/$jobId", params: { jobId } }));
                    }}
                  >
                    <Car />
                    <span>{washes.job.number}</span>
                    <span className="ml-auto font-mono text-xs text-muted-foreground">
                      {washes.job.plate}
                    </span>
                  </CommandItem>
                ) : null}
                {washes.vehicles.map((vehicle) => (
                  <CommandItem
                    key={vehicle._id}
                    value={vehicle._id}
                    onSelect={() =>
                      go(() =>
                        navigate({
                          to: "/customers/$customerId",
                          params: { customerId: vehicle.customerId },
                        }),
                      )
                    }
                  >
                    <Car />
                    <span className="font-mono">{vehicle.plate}</span>
                    <span className="ml-auto text-xs text-muted-foreground">{vehicle.make}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
            {customers && customers.length > 0 ? (
              <CommandGroup heading="Customers">
                {customers.map((customer) => (
                  <CommandItem
                    key={customer._id}
                    value={customer._id}
                    onSelect={() =>
                      go(() =>
                        navigate({
                          to: "/customers/$customerId",
                          params: { customerId: customer._id },
                        }),
                      )
                    }
                  >
                    <span className="truncate">{customer.fullName}</span>
                    <span className="ml-auto font-mono text-xs text-muted-foreground">
                      {customer.number} · {customer.phone}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
