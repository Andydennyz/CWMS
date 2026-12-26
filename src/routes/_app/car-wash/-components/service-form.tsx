import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "convex/react";
import { Controller, useForm, useWatch } from "react-hook-form";
import {
  serviceDefaults,
  servicePayload,
  serviceSchema,
  type ServiceValues,
} from "./service-schema.ts";
import SelectField from "@/components/form/select-field.tsx";
import TextField from "@/components/form/text-field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel";
import { SERVICE_KINDS, type VehicleSize } from "@/convex/shared/carWash.ts";
import { runAction } from "@/lib/run-action.ts";

const PRICING = { by_size: "Depends on vehicle size", fixed: "One price for every vehicle" };
const COMMISSION = { none: "No commission", fixed: "Fixed amount", percent: "Percentage of price" };

export default function ServiceForm({
  service,
  services,
  sizes,
  onDone,
}: {
  service?: Doc<"washServices">;
  services: Doc<"washServices">[];
  sizes: VehicleSize[];
  onDone: () => void;
}) {
  const save = useMutation(api.washes.setup.saveService);
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ServiceValues>({
    resolver: zodResolver(serviceSchema),
    defaultValues: serviceDefaults(service, sizes),
  });
  const [kind, pricing, commissionType] = useWatch({
    control,
    name: ["kind", "pricing", "commissionType"],
  });
  const includable = services.filter((s) => s._id !== service?._id && s.kind !== "package");

  const submit = handleSubmit(async (values) => {
    const ok = await runAction(
      () => save({ serviceId: service?._id, ...servicePayload(values) }),
      "Service saved",
      "Could not save the service",
    );
    if (ok) onDone();
  });

  const select = (
    name: "kind" | "pricing" | "commissionType",
    label: string,
    options: Record<string, string>,
  ) => (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <SelectField label={label} value={field.value} onChange={field.onChange} options={options} />
      )}
    />
  );

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <TextField label="Name" placeholder="Exterior wash" error={errors.name?.message} {...register("name")} />
      <TextField label="Description" {...register("description")} />
      <div className="grid gap-4 sm:grid-cols-2">
        {select("kind", "Type", SERVICE_KINDS)}
        <TextField label="Duration (minutes)" inputMode="numeric" error={errors.duration?.message} {...register("duration")} />
      </div>
      {kind === "package" && includable.length > 0 ? (
        <Controller
          control={control}
          name="includes"
          render={({ field }) => (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">What the package includes</legend>
              <div className="flex flex-wrap gap-2">
                {includable.map((item) => (
                  <label key={item._id} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                    <Checkbox
                      checked={field.value.includes(item._id)}
                      onCheckedChange={(checked) =>
                        field.onChange(
                          checked === true
                            ? [...field.value, item._id]
                            : field.value.filter((id) => id !== item._id),
                        )
                      }
                    />
                    {item.name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        />
      ) : null}
      {select("pricing", "Pricing", PRICING)}
      {pricing === "fixed" ? (
        <TextField label="Price" inputMode="decimal" placeholder="500" error={errors.price?.message} {...register("price")} />
      ) : (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Price by size (leave blank if not offered)</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {sizes.map((size) => (
              <TextField
                key={size.key}
                label={size.label}
                inputMode="decimal"
                error={errors.sizePrices?.[size.key]?.message}
                {...register(`sizePrices.${size.key}`)}
              />
            ))}
          </div>
          {errors.price ? <p className="text-sm text-destructive">{errors.price.message}</p> : null}
        </fieldset>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {select("commissionType", "Attendant commission", COMMISSION)}
        {commissionType !== "none" ? (
          <TextField
            label={commissionType === "percent" ? "Percent" : "Amount"}
            inputMode="decimal"
            error={errors.commissionValue?.message}
            {...register("commissionValue")}
          />
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">
        Service commission applies when the business commission method is set to per service.
      </p>
      <Controller
        control={control}
        name="active"
        render={({ field }) => (
          <label className="flex items-center justify-between text-sm">
            Offered to customers
            <Switch checked={field.value} onCheckedChange={field.onChange} />
          </label>
        )}
      />
      <div className="flex justify-end">
        <Button type="submit" disabled={isSubmitting}>
          Save service
        </Button>
      </div>
    </form>
  );
}
