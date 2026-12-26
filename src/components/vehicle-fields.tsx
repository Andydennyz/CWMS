import { Controller, useFormContext } from "react-hook-form";
import SelectField from "@/components/form/select-field.tsx";
import TextField from "@/components/form/text-field.tsx";
import type { VehicleSize } from "@/convex/shared/carWash.ts";

export type VehicleValues = {
  make: string;
  model: string;
  color: string;
  size: string;
};

/** Make, model, color and size. Must sit inside a `FormProvider`. */
export default function VehicleFields({ sizes }: { sizes: VehicleSize[] }) {
  const {
    register,
    control,
    formState: { errors },
  } = useFormContext<VehicleValues>();

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField label="Make" placeholder="Toyota" error={errors.make?.message} {...register("make")} />
      <TextField label="Model" placeholder="Axio" {...register("model")} />
      <TextField label="Color" placeholder="Silver" {...register("color")} />
      <Controller
        control={control}
        name="size"
        render={({ field }) => (
          <SelectField
            label="Vehicle size"
            value={field.value}
            onChange={field.onChange}
            options={Object.fromEntries(sizes.map((s) => [s.key, s.label]))}
            error={errors.size?.message}
          />
        )}
      />
    </div>
  );
}
