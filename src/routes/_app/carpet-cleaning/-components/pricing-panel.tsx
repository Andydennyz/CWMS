import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Pencil, Plus } from "lucide-react";
import { z } from "zod";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import SelectField from "@/components/form/select-field.tsx";
import TextField from "@/components/form/text-field.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { moneyInput, parseMoney } from "@/convex/shared/money.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useMoney } from "@/hooks/use-money.ts";
import { runAction } from "@/lib/run-action.ts";

const ruleSchema = z.object({
  category: z.string().trim().min(1, "Enter a carpet category").max(60),
  method: z.string().trim().min(1, "Enter a cleaning method").max(60),
  rate: z.string().refine((value) => {
    const cents = parseMoney(value);
    return cents !== null && cents > 0;
  }, "Enter a price greater than zero"),
  minimum: z
    .string()
    .refine(
      (value) => !value.trim() || parseMoney(value) !== null,
      "Enter a valid minimum charge",
    ),
  active: z.boolean(),
});

type RuleValues = z.infer<typeof ruleSchema>;

const extraSchema = z.object({
  name: z.string().trim().min(1, "Enter a charge name").max(80),
  kind: z.enum(["treatment", "special_handling"]),
  price: z
    .string()
    .refine((value) => parseMoney(value) !== null, "Enter a valid charge"),
  active: z.boolean(),
});

type ExtraValues = z.infer<typeof extraSchema>;

function PricingRuleForm({
  branchId,
  rule,
  onDone,
}: {
  branchId: Id<"branches">;
  rule?: Doc<"carpetPricingRules">;
  onDone: () => void;
}) {
  const save = useMutation(api.carpet.setup.savePricingRule);
  const form = useForm<RuleValues>({
    resolver: zodResolver(ruleSchema),
    defaultValues: {
      category: rule?.category ?? "",
      method: rule?.method ?? "",
      rate: rule ? moneyInput(rule.rateCentsPerSquareMeter) : "",
      minimum: rule ? moneyInput(rule.minimumChargeCents) : "",
      active: rule?.active ?? true,
    },
  });
  const submit = form.handleSubmit(async (values) => {
    const rateCentsPerSquareMeter = parseMoney(values.rate);
    const minimumChargeCents = values.minimum.trim()
      ? parseMoney(values.minimum)
      : 0;
    if (rateCentsPerSquareMeter === null) {
      form.setError("rate", { message: "Enter a valid price" });
      return;
    }
    if (minimumChargeCents === null) {
      form.setError("minimum", { message: "Enter a valid minimum charge" });
      return;
    }
    const ok = await runAction(
      () =>
        save({
          ruleId: rule?._id,
          branchId,
          category: values.category,
          method: values.method,
          rateCentsPerSquareMeter,
          minimumChargeCents,
          active: values.active,
        }),
      "Carpet pricing rule saved",
      "Could not save the pricing rule",
    );
    if (ok) onDone();
  });

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Carpet category"
          placeholder="Wool"
          error={form.formState.errors.category?.message}
          {...form.register("category")}
        />
        <TextField
          label="Cleaning method"
          placeholder="Deep wash"
          error={form.formState.errors.method?.message}
          {...form.register("method")}
        />
        <TextField
          label="Price per square metre"
          inputMode="decimal"
          placeholder="250"
          error={form.formState.errors.rate?.message}
          {...form.register("rate")}
        />
        <TextField
          label="Minimum charge per carpet"
          inputMode="decimal"
          placeholder="0"
          error={form.formState.errors.minimum?.message}
          {...form.register("minimum")}
        />
      </div>
      <Controller
        control={form.control}
        name="active"
        render={({ field }) => (
          <label className="flex items-center justify-between text-sm">
            Available for new orders
            <Switch checked={field.value} onCheckedChange={field.onChange} />
          </label>
        )}
      />
      <div className="flex justify-end">
        <Button type="submit" disabled={form.formState.isSubmitting}>
          Save price rule
        </Button>
      </div>
    </form>
  );
}

function ExtraForm({
  branchId,
  extra,
  onDone,
}: {
  branchId: Id<"branches">;
  extra?: Doc<"carpetExtras">;
  onDone: () => void;
}) {
  const save = useMutation(api.carpet.setup.saveExtra);
  const form = useForm<ExtraValues>({
    resolver: zodResolver(extraSchema),
    defaultValues: {
      name: extra?.name ?? "",
      kind: extra?.kind ?? "treatment",
      price: extra ? moneyInput(extra.priceCents) : "",
      active: extra?.active ?? true,
    },
  });
  const submit = form.handleSubmit(async (values) => {
    const priceCents = parseMoney(values.price);
    if (priceCents === null) {
      form.setError("price", { message: "Enter a valid charge" });
      return;
    }
    const ok = await runAction(
      () =>
        save({
          extraId: extra?._id,
          branchId,
          name: values.name,
          kind: values.kind,
          priceCents,
          active: values.active,
        }),
      "Additional charge saved",
      "Could not save the additional charge",
    );
    if (ok) onDone();
  });

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <TextField
        label="Charge name"
        placeholder="Stain treatment"
        error={form.formState.errors.name?.message}
        {...form.register("name")}
      />
      <Controller
        control={form.control}
        name="kind"
        render={({ field }) => (
          <SelectField
            label="Charge type"
            value={field.value}
            onChange={field.onChange}
            options={{
              treatment: "Treatment",
              special_handling: "Special handling",
            }}
          />
        )}
      />
      <TextField
        label="Flat charge"
        inputMode="decimal"
        placeholder="0"
        error={form.formState.errors.price?.message}
        {...form.register("price")}
      />
      <Controller
        control={form.control}
        name="active"
        render={({ field }) => (
          <label className="flex items-center justify-between text-sm">
            Available for new orders
            <Switch checked={field.value} onCheckedChange={field.onChange} />
          </label>
        )}
      />
      <div className="flex justify-end">
        <Button type="submit" disabled={form.formState.isSubmitting}>
          Save charge
        </Button>
      </div>
    </form>
  );
}

function SettingsForm({
  branchId,
  transportFeeCents,
  minimumOrderCents,
}: {
  branchId: Id<"branches">;
  transportFeeCents: number;
  minimumOrderCents: number;
}) {
  const save = useMutation(api.carpet.setup.saveSettings);
  const { register, reset, handleSubmit, setError, clearErrors, formState } =
    useForm<{
      transport: string;
      minimum: string;
    }>({
      defaultValues: {
        transport: moneyInput(transportFeeCents),
        minimum: moneyInput(minimumOrderCents),
      },
    });
  useEffect(() => {
    reset({
      transport: moneyInput(transportFeeCents),
      minimum: moneyInput(minimumOrderCents),
    });
  }, [reset, transportFeeCents, minimumOrderCents]);
  const submit = handleSubmit(async (values) => {
    const transport = values.transport.trim()
      ? parseMoney(values.transport)
      : 0;
    const minimum = values.minimum.trim() ? parseMoney(values.minimum) : 0;
    if (transport === null) {
      setError("transport", { message: "Enter a valid transport fee" });
    } else {
      clearErrors("transport");
    }
    if (minimum === null) {
      setError("minimum", { message: "Enter a valid minimum amount" });
    } else {
      clearErrors("minimum");
    }
    if (transport === null || minimum === null) {
      return;
    }
    await runAction(
      () =>
        save({
          branchId,
          transportFeeCents: transport,
          minimumOrderCents: minimum,
        }),
      "Carpet charges updated",
      "Could not update carpet charges",
    );
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-heading">Order-wide charges</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={submit}
          className="grid gap-4 sm:grid-cols-[1fr_1fr_auto]"
          noValidate
        >
          <TextField
            label="Standard transport fee"
            inputMode="decimal"
            error={formState.errors.transport?.message}
            {...register("transport")}
          />
          <TextField
            label="Minimum order amount"
            inputMode="decimal"
            error={formState.errors.minimum?.message}
            {...register("minimum")}
          />
          <div className="flex items-end">
            <Button type="submit" disabled={formState.isSubmitting}>
              Save charges
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export default function PricingPanel({
  branchId,
}: {
  branchId: Id<"branches">;
}) {
  const { can } = useWorkspace();
  const money = useMoney();
  const configuration = useAuthedQuery(api.carpet.setup.configuration, {
    branchId,
  });
  const [editingRule, setEditingRule] =
    useState<Doc<"carpetPricingRules"> | null>();
  const [editingExtra, setEditingExtra] =
    useState<Doc<"carpetExtras"> | null>();
  const canEdit = can("carpets.configure");

  if (!configuration) return <Skeleton className="h-96" />;

  return (
    <div className="space-y-4">
      <SettingsForm
        key={branchId}
        branchId={branchId}
        transportFeeCents={configuration.settings.transportFeeCents}
        minimumOrderCents={configuration.settings.minimumOrderCents}
      />
      <Card>
        <CardHeader className="flex-row items-center justify-between gap-3">
          <div>
            <CardTitle className="font-heading">
              Rates by carpet and method
            </CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              New quotes use these rates; saved orders keep their original price
              snapshots.
            </p>
          </div>
          {canEdit ? (
            <Button size="sm" onClick={() => setEditingRule(null)}>
              <Plus />
              Add rate
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          {configuration.rules.length === 0 ? (
            <Empty className="min-h-36">
              <EmptyHeader>
                <EmptyTitle>No carpet rates configured</EmptyTitle>
                <EmptyDescription>
                  Add a category and cleaning method before registering a carpet
                  order.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="divide-y">
              {configuration.rules.map((rule) => (
                <div
                  key={rule._id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      {rule.category}{" "}
                      <span className="text-muted-foreground">·</span>{" "}
                      {rule.method}
                    </p>
                    <p className="font-mono text-sm text-muted-foreground">
                      {money(rule.rateCentsPerSquareMeter)} / m²
                      {rule.minimumChargeCents
                        ? ` · min ${money(rule.minimumChargeCents)}`
                        : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={rule.active ? "secondary" : "outline"}>
                      {rule.active ? "Active" : "Paused"}
                    </Badge>
                    {canEdit ? (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        onClick={() => setEditingRule(rule)}
                      >
                        <Pencil />
                        <span className="sr-only">
                          Edit {rule.category} {rule.method} rate
                        </span>
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex-row items-center justify-between gap-3">
          <div>
            <CardTitle className="font-heading">
              Treatments and special handling
            </CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              Flat-rate extras can be selected per carpet during order entry.
            </p>
          </div>
          {canEdit ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setEditingExtra(null)}
            >
              <Plus />
              Add charge
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          {configuration.extras.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No additional charges configured.
            </p>
          ) : (
            <div className="divide-y">
              {configuration.extras.map((extra) => (
                <div
                  key={extra._id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div>
                    <p className="font-medium">{extra.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {extra.kind === "treatment"
                        ? "Treatment"
                        : "Special handling"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono">{money(extra.priceCents)}</span>
                    <Badge variant={extra.active ? "secondary" : "outline"}>
                      {extra.active ? "Active" : "Paused"}
                    </Badge>
                    {canEdit ? (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        onClick={() => setEditingExtra(extra)}
                      >
                        <Pencil />
                        <span className="sr-only">Edit {extra.name}</span>
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      <Dialog
        open={editingRule !== undefined}
        onOpenChange={(open) => {
          if (!open) setEditingRule(undefined);
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-heading">
              {editingRule ? "Edit carpet rate" : "Add carpet rate"}
            </DialogTitle>
          </DialogHeader>
          <PricingRuleForm
            key={editingRule?._id ?? "new-rule"}
            branchId={branchId}
            rule={editingRule ?? undefined}
            onDone={() => setEditingRule(undefined)}
          />
        </DialogContent>
      </Dialog>
      <Dialog
        open={editingExtra !== undefined}
        onOpenChange={(open) => {
          if (!open) setEditingExtra(undefined);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-heading">
              {editingExtra
                ? "Edit additional charge"
                : "Add additional charge"}
            </DialogTitle>
          </DialogHeader>
          <ExtraForm
            key={editingExtra?._id ?? "new-extra"}
            branchId={branchId}
            extra={editingExtra ?? undefined}
            onDone={() => setEditingExtra(undefined)}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
