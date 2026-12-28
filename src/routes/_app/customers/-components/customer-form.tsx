import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "convex/react";
import { LocateFixed } from "lucide-react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import {
  customerSchema,
  toFormValues,
  toPayload,
  type CustomerFormValues,
} from "./customer-schema.ts";
import DuplicateWarning from "./duplicate-warning.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import SelectField from "@/components/form/select-field.tsx";
import TextField from "@/components/form/text-field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Field, FieldError, FieldLabel } from "@/components/ui/field.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import {
  CONTACT_CHANNELS,
  CUSTOMER_CATEGORIES,
  CUSTOMER_STATUSES,
} from "@/convex/shared/customers.ts";
import { errorMessage } from "@/lib/errors.ts";

type SelectName = "category" | "preferredChannel" | "status" | "branchId";

export default function CustomerForm({
  customer,
  onSaved,
}: {
  customer?: Doc<"customers">;
  onSaved: (id: Id<"customers">) => void;
}) {
  const { branches, branchId, employee } = useWorkspace();
  const create = useMutation(api.customers.mutations.create);
  const update = useMutation(api.customers.mutations.update);
  const defaultBranch = branchId ?? employee.branchId ?? branches[0]?._id ?? "";
  const form = useForm<CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: toFormValues(customer, defaultBranch),
  });
  const { register, control, handleSubmit, setValue, formState } = form;
  const { errors, isSubmitting } = formState;
  const [fullName, phone, email, preferredChannel] = useWatch({
    control,
    name: ["fullName", "phone", "email", "preferredChannel"],
  });

  const branchOptions: Record<string, string> = {};
  for (const branch of branches) {
    if (branch.active || branch._id === customer?.branchId)
      branchOptions[branch._id] = branch.name;
  }
  // Staff limited to one branch may still edit customers registered elsewhere.
  if (customer && !branchOptions[customer.branchId]) {
    branchOptions[customer.branchId] = "Another branch";
  }

  const submit = handleSubmit(async (values) => {
    try {
      const payload = toPayload(values);
      if (customer) {
        await update({ customerId: customer._id, customer: payload });
        toast.success("Customer updated");
        onSaved(customer._id);
      } else {
        const id = await create({ customer: payload });
        toast.success("Customer registered");
        onSaved(id);
      }
    } catch (error) {
      toast.error(errorMessage(error, "Could not save the customer"));
    }
  });

  const useMyLocation = () => {
    if (!("geolocation" in navigator)) {
      toast.error("This device cannot share its location");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setValue("latitude", position.coords.latitude.toFixed(6), {
          shouldValidate: true,
        });
        setValue("longitude", position.coords.longitude.toFixed(6), {
          shouldValidate: true,
        });
      },
      () =>
        toast.error(
          "Location is blocked. Allow it in your browser settings and try again.",
        ),
    );
  };

  const select = (
    name: SelectName,
    label: string,
    options: Record<string, string>,
  ) => (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <SelectField
          label={label}
          value={field.value}
          onChange={(value) => {
            if (name === "preferredChannel" && value !== field.value) {
              setValue("messageConsent", false, { shouldDirty: true });
            }
            field.onChange(value);
          }}
          options={options}
          error={errors[name]?.message}
        />
      )}
    />
  );

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Full name"
          placeholder="Jane Wanjiru"
          error={errors.fullName?.message}
          {...register("fullName")}
        />
        <TextField
          label="Phone number"
          type="tel"
          placeholder="0712 345 678"
          error={errors.phone?.message}
          {...register("phone")}
        />
        <TextField
          label="Alternative phone"
          type="tel"
          error={errors.altPhone?.message}
          {...register("altPhone")}
        />
        <TextField
          label="Email"
          type="email"
          placeholder="jane@example.com"
          error={errors.email?.message}
          {...register("email")}
        />
      </div>
      <DuplicateWarning
        phone={phone}
        email={email}
        fullName={fullName}
        excludeId={customer?._id}
      />
      <TextField
        label="Physical address"
        placeholder="Estate, street, house number"
        error={errors.address?.message}
        {...register("address")}
      />
      <div className="grid items-end gap-4 sm:grid-cols-[1fr_1fr_auto]">
        <TextField
          label="Latitude"
          inputMode="decimal"
          placeholder="-1.2921"
          error={errors.latitude?.message}
          {...register("latitude")}
        />
        <TextField
          label="Longitude"
          inputMode="decimal"
          placeholder="36.8219"
          error={errors.longitude?.message}
          {...register("longitude")}
        />
        <Button type="button" variant="secondary" onClick={useMyLocation}>
          <LocateFixed />
          Use this device's location
        </Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {select("category", "Category", CUSTOMER_CATEGORIES)}
        {select("preferredChannel", "Preferred channel", CONTACT_CHANNELS)}
        {select("status", "Status", CUSTOMER_STATUSES)}
        {select("branchId", "Home branch", branchOptions)}
      </div>
      <Controller
        control={control}
        name="messageConsent"
        render={({ field }) => (
          <label className="flex items-start gap-2 text-sm">
            <Checkbox
              checked={field.value}
              disabled={preferredChannel === "phone"}
              onCheckedChange={(checked) => field.onChange(checked === true)}
              aria-invalid={Boolean(errors.messageConsent)}
            />
            <span>
              Customer has explicitly opted in to service updates on their
              preferred channel. Choose SMS, WhatsApp or email to enable this.
            </span>
          </label>
        )}
      />
      <Field data-invalid={!!errors.notes}>
        <FieldLabel htmlFor="notes">Notes</FieldLabel>
        <Textarea id="notes" rows={3} {...register("notes")} />
        {errors.notes ? <FieldError>{errors.notes.message}</FieldError> : null}
      </Field>
      <div className="flex justify-end">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? <Spinner /> : null}
          {customer ? "Save changes" : "Register customer"}
        </Button>
      </div>
    </form>
  );
}
