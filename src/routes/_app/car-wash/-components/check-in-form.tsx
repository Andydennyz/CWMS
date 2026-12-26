import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState, type ReactNode } from "react";
import { Controller, FormProvider, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import CustomerPicker, { type CustomerChoice } from "./customer-picker.tsx";
import ServicePicker, { selectionTotals } from "./service-picker.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import SelectField from "@/components/form/select-field.tsx";
import TextField from "@/components/form/text-field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Field, FieldLabel } from "@/components/ui/field.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import VehicleFields from "@/components/vehicle-fields.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel";
import { parseMoney } from "@/convex/shared/money.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useMoney } from "@/hooks/use-money.ts";
import { errorMessage } from "@/lib/errors.ts";
import { formatDuration } from "@/lib/format.ts";

const schema = z.object({
  make: z.string().trim().min(1, "Enter the make"),
  model: z.string(),
  color: z.string(),
  size: z.string().min(1, "Choose a size"),
  condition: z.string(),
  instructions: z.string(),
  attendantId: z.string(),
  bayId: z.string(),
  discount: z.string().refine((v) => !v.trim() || parseMoney(v) !== null, "Enter an amount"),
  discountReason: z.string(),
});

export type KnownVehicle = FunctionReturnType<typeof api.washes.vehicles.findByPlate>;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-heading">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}

export default function CheckInForm({
  plate,
  known,
  initialCustomer,
}: {
  plate: string;
  known: KnownVehicle;
  initialCustomer: CustomerChoice;
}) {
  const { branches, branchId, employee, can } = useWorkspace();
  const navigate = useNavigate();
  const money = useMoney();
  const checkIn = useMutation(api.washes.jobs.checkIn);
  const [branch, setBranch] = useState<string>(branchId ?? employee.branchId ?? branches[0]?._id ?? "");
  const [customer, setCustomer] = useState(initialCustomer);
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const branchRecord = branches.find((b) => b._id === branch);

  const services = useAuthedQuery(api.washes.setup.services, {});
  const settings = useAuthedQuery(api.washes.setup.settings, {});
  const branchArg = branchRecord ? { branchId: branchRecord._id } : "skip";
  const attendants = useAuthedQuery(api.washes.queries.attendants, branchArg);
  const bays = useAuthedQuery(api.washes.setup.bays, branchArg);

  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      make: known?.vehicle.make ?? "",
      model: known?.vehicle.model ?? "",
      color: known?.vehicle.color ?? "",
      size: known?.vehicle.size ?? "",
      condition: "",
      instructions: "",
      attendantId: "none",
      bayId: "none",
      discount: "",
      discountReason: "",
    },
  });
  const { register, control, handleSubmit, formState } = form;
  const { errors, isSubmitting } = formState;
  const [size, discount] = useWatch({ control, name: ["size", "discount"] });

  if (!services || !settings) return <Skeleton className="h-96" />;
  if (!services.some((s) => s.active)) {
    return (
      <Section title="Add your services first">
        <p className="text-sm text-muted-foreground">
          Check-in needs at least one service with a price.
        </p>
        <Button nativeButton={false} render={<Link to="/car-wash" search={{ tab: "services" }} />}>
          Go to services
        </Button>
      </Section>
    );
  }

  const totals = selectionTotals(services, size, serviceIds);
  const discountCents = parseMoney(discount) ?? 0;

  const submit = handleSubmit(async (values) => {
    if (!branchRecord) return void toast.error("Choose a branch");
    if (customer.kind === "none") return void toast.error("Choose or add the customer");
    if (serviceIds.length === 0) return void toast.error("Choose at least one service");
    try {
      const jobId = await checkIn({
        branchId: branchRecord._id,
        customer:
          customer.kind === "existing"
            ? { kind: "existing", customerId: customer.customerId }
            : { kind: "new", fullName: customer.fullName, phone: customer.phone },
        vehicle: {
          plate,
          make: values.make,
          model: values.model,
          color: values.color,
          size: values.size,
        },
        serviceIds: serviceIds as Id<"washServices">[],
        discountCents: parseMoney(values.discount) ?? 0,
        discountReason: values.discountReason || undefined,
        attendantId: attendants?.find((a) => a._id === values.attendantId)?._id,
        bayId: bays?.find((b) => b._id === values.bayId)?._id,
        condition: values.condition || undefined,
        instructions: values.instructions || undefined,
      });
      toast.success(`${plate} checked in`);
      await navigate({ to: "/car-wash/$jobId", params: { jobId } });
    } catch (error) {
      toast.error(errorMessage(error, "Could not check in the vehicle"));
    }
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {can("branches.all") && branches.length > 1 ? (
          <SelectField
            label="Branch"
            className="max-w-xs"
            value={branch}
            options={Object.fromEntries(branches.filter((b) => b.active).map((b) => [b._id, b.name]))}
            onChange={setBranch}
          />
        ) : null}
        <Section title="Customer">
          <CustomerPicker value={customer} onChange={setCustomer} />
        </Section>
        <Section title="Vehicle">
          <VehicleFields sizes={settings.sizes} />
          <Field>
            <FieldLabel htmlFor="condition">Condition on arrival</FieldLabel>
            <Textarea id="condition" rows={2} placeholder="Scratches, dents, items left inside" {...register("condition")} />
          </Field>
        </Section>
        <Section title="Services">
          {size ? (
            <ServicePicker services={services} size={size} selected={serviceIds} onChange={setServiceIds} />
          ) : (
            <p className="text-sm text-muted-foreground">Choose the vehicle size to see prices.</p>
          )}
          <Field>
            <FieldLabel htmlFor="instructions">Special instructions</FieldLabel>
            <Textarea id="instructions" rows={2} {...register("instructions")} />
          </Field>
          {can("payments.credit") ? (
            <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
              <TextField label="Discount" inputMode="decimal" error={errors.discount?.message} {...register("discount")} />
              {discountCents > 0 ? (
                <TextField label="Reason for discount" {...register("discountReason")} />
              ) : null}
            </div>
          ) : null}
        </Section>
        <Section title="Assign (optional)">
          <div className="grid gap-4 sm:grid-cols-2">
            <Controller
              control={control}
              name="attendantId"
              render={({ field }) => (
                <SelectField
                  label="Attendant"
                  value={field.value}
                  onChange={field.onChange}
                  options={{ none: "Assign later", ...Object.fromEntries((attendants ?? []).map((a) => [a._id, a.fullName])) }}
                />
              )}
            />
            <Controller
              control={control}
              name="bayId"
              render={({ field }) => (
                <SelectField
                  label="Washing bay"
                  value={field.value}
                  onChange={field.onChange}
                  options={{
                    none: "Assign later",
                    ...Object.fromEntries(
                      (bays ?? []).filter((b) => !b.occupied && !b.maintenance).map((b) => [b._id, b.name]),
                    ),
                  }}
                />
              )}
            />
          </div>
        </Section>
        <div className="sticky bottom-0 flex items-center justify-between gap-4 rounded-xl border bg-card p-4 shadow-lg">
          <div>
            <p className="font-mono text-2xl">{money(Math.max(totals.cents - discountCents, 0))}</p>
            <p className="text-xs text-muted-foreground">
              {serviceIds.length} selected · about {formatDuration(totals.minutes)}
            </p>
          </div>
          <Button type="submit" size="lg" disabled={isSubmitting}>
            {isSubmitting ? <Spinner /> : null}
            Check in
          </Button>
        </div>
      </form>
    </FormProvider>
  );
}
