import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import SelectField from "@/components/form/select-field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { moneyInput, parseMoney } from "@/convex/shared/money.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { runAction } from "@/lib/run-action.ts";

const RATE_MODES = {
  default: "Business method",
  percent: "Percentage",
  per_vehicle: "Amount per vehicle",
  none: "No commission",
};

type Mode = keyof typeof RATE_MODES;
const isMode = (value: string): value is Mode => value in RATE_MODES;

function RateRow({
  employee,
  rate,
}: {
  employee: { _id: Id<"employees">; fullName: string };
  rate?: Doc<"washCommissionRates">;
}) {
  const setRate = useMutation(api.washes.setup.setCommissionRate);
  const [mode, setMode] = useState<Mode>(rate?.mode ?? "default");
  const [value, setValue] = useState(rate ? moneyInput(rate.value) : "");
  const needsValue = mode === "percent" || mode === "per_vehicle";

  const save = async () => {
    const parsed = needsValue ? parseMoney(value) : 0;
    if (parsed === null) {
      toast.error("Enter a plain number");
      return;
    }
    await runAction(
      () => setRate({ employeeId: employee._id, mode, value: parsed }),
      `Saved the rate for ${employee.fullName}`,
      "Could not save the rate",
    );
  };

  return (
    <li className="flex flex-wrap items-center gap-2 py-3">
      <span className="min-w-40 flex-1 truncate text-sm font-medium">{employee.fullName}</span>
      <SelectField
        label={`Commission for ${employee.fullName}`}
        hideLabel
        className="w-48"
        value={mode}
        options={RATE_MODES}
        onChange={(next) => {
          if (isMode(next)) setMode(next);
        }}
      />
      {needsValue ? (
        <Input
          className="w-28"
          inputMode="decimal"
          aria-label={mode === "percent" ? "Percent" : "Amount"}
          placeholder={mode === "percent" ? "%" : "Amount"}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      ) : null}
      <Button size="sm" variant="secondary" onClick={() => void save()}>
        Save
      </Button>
    </li>
  );
}

export default function CommissionRates() {
  const { branchId, branches, employee } = useWorkspace();
  const branch = branchId ?? employee.branchId ?? branches[0]?._id;
  const staff = useAuthedQuery(api.washes.queries.attendants, branch ? { branchId: branch } : "skip");
  const rates = useAuthedQuery(api.washes.setup.commissionRates, {});
  if (!staff || !rates) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-heading">Individual rates</CardTitle>
        <CardDescription>
          Override the business method for one person at {branches.find((b) => b._id === branch)?.name}.
          Switch branch in the top bar to see other teams.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {staff.length === 0 ? (
          <p className="text-sm text-muted-foreground">No attendants at this branch yet.</p>
        ) : (
          <ul className="divide-y">
            {staff.map((person) => {
              const rate = rates.find((r) => r.employeeId === person._id);
              return <RateRow key={`${person._id}:${rate?._id ?? ""}`} employee={person} rate={rate} />;
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
