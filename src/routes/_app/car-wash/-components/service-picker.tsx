import { Checkbox } from "@/components/ui/checkbox.tsx";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { priceFor, SERVICE_KINDS } from "@/convex/shared/carWash.ts";
import { useMoney } from "@/hooks/use-money.ts";
import { formatDuration } from "@/lib/format.ts";

const ORDER = ["package", "service", "addon"] as const;

type Props = {
  services: Doc<"washServices">[];
  size: string;
  selected: string[];
  onChange: (next: string[]) => void;
  /** Items already on a job keep their agreed price. */
  locked?: Doc<"washJobs">["items"];
};

export function selectionTotals(
  services: Doc<"washServices">[],
  size: string,
  selected: string[],
  locked: Doc<"washJobs">["items"] = [],
) {
  let cents = 0;
  let minutes = 0;
  for (const id of selected) {
    const agreed = locked.find((item) => item.serviceId === id);
    const service = services.find((s) => s._id === id);
    cents += agreed?.priceCents ?? (service ? (priceFor(service, size) ?? 0) : 0);
    minutes += agreed?.durationMinutes ?? service?.durationMinutes ?? 0;
  }
  return { cents, minutes };
}

export default function ServicePicker({ services, size, selected, onChange, locked = [] }: Props) {
  const money = useMoney();
  const names = new Map(services.map((s) => [s._id, s.name]));
  const toggle = (id: Id<"washServices">, checked: boolean) =>
    onChange(checked ? [...selected, id] : selected.filter((s) => s !== id));

  return (
    <div className="space-y-4">
      {ORDER.map((kind) => {
        const rows = services.filter(
          (s) => s.kind === kind && (s.active || selected.includes(s._id)),
        );
        if (rows.length === 0) return null;
        return (
          <fieldset key={kind} className="space-y-2">
            <legend className="font-mono text-xs text-muted-foreground uppercase">
              {SERVICE_KINDS[kind]}s
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {rows.map((service) => {
                const agreed = locked.find((item) => item.serviceId === service._id);
                const price = agreed?.priceCents ?? priceFor(service, size);
                const includes = service.includes.flatMap((id) => names.get(id) ?? []);
                return (
                  <label
                    key={service._id}
                    className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-data-checked:border-primary has-data-checked:bg-accent"
                  >
                    <Checkbox
                      checked={selected.includes(service._id)}
                      disabled={price === undefined && !selected.includes(service._id)}
                      onCheckedChange={(checked) => toggle(service._id, checked === true)}
                    />
                    <span className="min-w-0 flex-1 space-y-0.5">
                      <span className="block text-sm font-medium">{service.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {formatDuration(service.durationMinutes)}
                        {includes.length > 0 ? ` · ${includes.join(", ")}` : ""}
                      </span>
                    </span>
                    <span className="font-mono text-sm whitespace-nowrap">
                      {price === undefined ? "-" : money(price)}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}
