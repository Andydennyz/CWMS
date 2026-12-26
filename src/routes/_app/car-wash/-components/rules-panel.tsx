import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import CommissionRates from "./commission-rates.tsx";
import SelectField from "@/components/form/select-field.tsx";
import TextField from "@/components/form/text-field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { api } from "@/convex/_generated/api.js";
import { CORE_STAGES, DEFAULT_STAGES } from "@/convex/shared/carWash.ts";
import { moneyInput, parseMoney } from "@/convex/shared/money.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { runAction } from "@/lib/run-action.ts";

type Settings = FunctionReturnType<typeof api.washes.setup.settings>;

const MODES = {
  none: "No commission",
  per_service: "Set on each service",
  percent: "Percentage of the job",
  per_vehicle: "Fixed amount per vehicle",
};

const isMode = (value: string): value is keyof typeof MODES => value in MODES;
const isBuiltIn = (key: string) => DEFAULT_STAGES.some((s) => s.key === key);
const newKey = () => `custom_${Date.now().toString(36)}`;

function RulesForm({ settings }: { settings: Settings }) {
  const save = useMutation(api.washes.setup.saveSettings);
  const [stages, setStages] = useState(settings.stages);
  const [sizes, setSizes] = useState(settings.sizes);
  const [mode, setMode] = useState(settings.commission.mode);
  const [percent, setPercent] = useState(moneyInput(settings.commission.percentBps));
  const [amount, setAmount] = useState(moneyInput(settings.commission.perVehicleCents));
  const [busy, setBusy] = useState(false);

  const addStage = () => {
    const at = stages.findIndex((s) => s.key === "inspection");
    setStages(stages.toSpliced(at, 0, { key: newKey(), label: "", enabled: true }));
  };

  const submit = async () => {
    // Percentages are stored in hundredths, which parses the same way as money.
    const percentBps = parseMoney(percent || "0");
    const perVehicleCents = parseMoney(amount || "0");
    if (percentBps === null || perVehicleCents === null) {
      toast.error("Enter commission as a plain number");
      return;
    }
    setBusy(true);
    await runAction(
      () => save({ stages, sizes, commission: { mode, percentBps, perVehicleCents } }),
      "Car wash rules saved",
      "Could not save the rules",
    );
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="font-heading">Queue stages</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {stages.map((stage, index) => (
              <div key={stage.key} className="flex items-center gap-2">
                <Input
                  aria-label={`Stage ${index + 1} name`}
                  placeholder="Stage name"
                  value={stage.label}
                  onChange={(e) =>
                    setStages(stages.map((s) => (s.key === stage.key ? { ...s, label: e.target.value } : s)))
                  }
                />
                {isBuiltIn(stage.key) ? (
                  <Switch
                    aria-label={`Use ${stage.label}`}
                    checked={stage.enabled}
                    disabled={CORE_STAGES.includes(stage.key)}
                    onCheckedChange={(enabled) =>
                      setStages(stages.map((s) => (s.key === stage.key ? { ...s, enabled } : s)))
                    }
                  />
                ) : (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Remove ${stage.label}`}
                    onClick={() => setStages(stages.filter((s) => s.key !== stage.key))}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
            ))}
            <Button size="sm" variant="secondary" onClick={addStage}>
              <Plus />
              Add a stage before inspection
            </Button>
          </CardContent>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="font-heading">Vehicle sizes</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {sizes.map((size, index) => (
                <div key={size.key} className="flex items-center gap-2">
                  <Input
                    aria-label={`Size ${index + 1} name`}
                    value={size.label}
                    onChange={(e) =>
                      setSizes(sizes.map((s) => (s.key === size.key ? { ...s, label: e.target.value } : s)))
                    }
                  />
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Remove ${size.label}`}
                    disabled={sizes.length === 1}
                    onClick={() => setSizes(sizes.filter((s) => s.key !== size.key))}
                  >
                    <Trash2 />
                  </Button>
                </div>
              ))}
              <Button size="sm" variant="secondary" onClick={() => setSizes([...sizes, { key: newKey(), label: "" }])}>
                <Plus />
                Add a size
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="font-heading">Commission method</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <SelectField
                label="Attendants earn"
                value={mode}
                options={MODES}
                onChange={(value) => {
                  if (isMode(value)) setMode(value);
                }}
              />
              {mode === "percent" ? (
                <TextField label="Percent of the job" name="percent" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} />
              ) : null}
              {mode === "per_vehicle" ? (
                <TextField label="Amount per vehicle" name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
              ) : null}
            </CardContent>
          </Card>
        </div>
      </div>
      <div className="flex justify-end">
        <Button disabled={busy} onClick={() => void submit()}>
          Save rules
        </Button>
      </div>
    </div>
  );
}

export default function RulesPanel() {
  const settings = useAuthedQuery(api.washes.setup.settings, {});
  if (!settings) return <Skeleton className="h-96" />;
  return (
    <div className="space-y-6">
      <RulesForm settings={settings} />
      <CommissionRates />
    </div>
  );
}
