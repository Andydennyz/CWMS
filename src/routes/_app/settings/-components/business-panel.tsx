import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "convex/react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import SelectField from "@/components/form/select-field.tsx";
import TextField from "@/components/form/text-field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel";
import { CURRENCIES } from "@/convex/shared/customers.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { errorMessage } from "@/lib/errors.ts";

const schema = z.object({
  name: z.string().trim().min(1, "Enter the business name"),
  phone: z.string(),
  email: z.union([z.literal(""), z.email("Enter a valid email")]),
  address: z.string(),
  currency: z.string(),
  departments: z.string(),
});

function ProfileForm({ settings }: { settings: Doc<"businessSettings"> }) {
  const update = useMutation(api.admin.settings.update);
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      name: settings.name,
      phone: settings.phone ?? "",
      email: settings.email ?? "",
      address: settings.address ?? "",
      currency: settings.currency,
      departments: settings.departments.join("\n"),
    },
  });

  const submit = handleSubmit(async (values) => {
    try {
      await update({ ...values, departments: values.departments.split("\n") });
      toast.success("Business settings saved");
    } catch (error) {
      toast.error(errorMessage(error, "Could not save settings"));
    }
  });

  return (
    <form onSubmit={submit} className="max-w-2xl space-y-4 rounded-xl border bg-card p-5" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Business name" error={errors.name?.message} {...register("name")} />
        <Controller
          control={control}
          name="currency"
          render={({ field }) => (
            <SelectField label="Default currency" value={field.value} onChange={field.onChange} options={Object.fromEntries(CURRENCIES.map((c) => [c, c]))} />
          )}
        />
        <TextField label="Phone" type="tel" {...register("phone")} />
        <TextField label="Email" type="email" error={errors.email?.message} {...register("email")} />
      </div>
      <TextField label="Address" {...register("address")} />
      <Field>
        <FieldLabel htmlFor="departments">Departments</FieldLabel>
        <Textarea id="departments" rows={6} {...register("departments")} />
        <FieldDescription>One per line.</FieldDescription>
      </Field>
      <div className="flex justify-end">
        <Button type="submit" disabled={isSubmitting}>
          Save settings
        </Button>
      </div>
    </form>
  );
}

export default function BusinessPanel() {
  const settings = useAuthedQuery(api.admin.settings.get, {});
  if (settings === undefined) return <Skeleton className="h-96 max-w-2xl" />;
  return settings ? <ProfileForm settings={settings} /> : null;
}
