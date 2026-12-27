import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "convex/react";
import { Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import CustomerPicker, {
  type CustomerChoice,
} from "../../car-wash/-components/customer-picker.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import SelectField from "@/components/form/select-field.tsx";
import TextField from "@/components/form/text-field.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Field, FieldLabel } from "@/components/ui/field.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel";
import {
  areaInSquareMeters,
  cleaningPriceCents,
} from "@/convex/shared/carpet.ts";
import { parseMoney } from "@/convex/shared/money.ts";
import { businessDay, addDays } from "@/convex/shared/time.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useMoney } from "@/hooks/use-money.ts";
import { errorMessage } from "@/lib/errors.ts";

const dimension = z
  .string()
  .trim()
  .refine(
    (value) =>
      /^\d+(\.\d{1,2})?$/.test(value) &&
      Number(value) > 0 &&
      Number(value) <= 100,
    {
      message: "Enter a dimension from 0.01 to 100",
    },
  );

const carpetSchema = z.object({
  description: z.string().trim().min(1, "Enter a description").max(160),
  color: z.string(),
  condition: z.string(),
  length: dimension,
  width: dimension,
  unit: z.enum(["m", "ft"]),
  pricingRuleId: z
    .string()
    .min(1, "Choose a carpet category and cleaning method"),
  extraIds: z.array(z.string()),
});

const orderSchema = z.object({
  pickupLocation: z.string().trim().min(1, "Enter a pickup location").max(300),
  deliveryLocation: z
    .string()
    .trim()
    .min(1, "Enter a delivery location")
    .max(300),
  pickupDate: z.string().min(1, "Choose a pickup date"),
  expectedCompletionDate: z
    .string()
    .min(1, "Choose an expected completion date"),
  instructions: z.string(),
  chargeTransport: z.boolean(),
  discount: z
    .string()
    .refine(
      (value) => !value.trim() || parseMoney(value) !== null,
      "Enter a valid discount",
    ),
  discountReason: z.string(),
  carpets: z.array(carpetSchema).min(1, "Add at least one carpet").max(30),
});

type OrderValues = z.infer<typeof orderSchema>;
type CarpetValues = OrderValues["carpets"][number];

const emptyCarpet: CarpetValues = {
  description: "",
  color: "",
  condition: "",
  length: "",
  width: "",
  unit: "m",
  pricingRuleId: "",
  extraIds: [],
};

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

export default function OrderForm({
  initialBranchId,
  onCreated,
  onCancel,
  onGoPricing,
}: {
  initialBranchId: Id<"branches">;
  onCreated: (id: Id<"carpetOrders">) => void;
  onCancel: () => void;
  onGoPricing: () => void;
}) {
  const { branches, can } = useWorkspace();
  const money = useMoney();
  const create = useMutation(api.carpet.orders.create);
  const [branchId, setBranchId] = useState<Id<"branches">>(initialBranchId);
  const [customer, setCustomer] = useState<CustomerChoice>({ kind: "none" });
  const configuration = useAuthedQuery(api.carpet.setup.configuration, {
    branchId,
  });
  const form = useForm<OrderValues>({
    resolver: zodResolver(orderSchema),
    defaultValues: {
      pickupLocation: "",
      deliveryLocation: "",
      pickupDate: businessDay(new Date()),
      expectedCompletionDate: addDays(businessDay(new Date()), 3),
      instructions: "",
      chargeTransport: true,
      discount: "",
      discountReason: "",
      carpets: [{ ...emptyCarpet }],
    },
  });
  const { control, register, handleSubmit, formState } = form;
  const { fields, append, remove } = useFieldArray({
    control,
    name: "carpets",
  });
  const watchedCarpets = useWatch({ control, name: "carpets" }) ?? [];
  const chargeTransport = useWatch({ control, name: "chargeTransport" });
  const discountInput = useWatch({ control, name: "discount" }) ?? "";
  const discountCents = parseMoney(discountInput) ?? 0;

  if (!configuration) return <Skeleton className="h-96" />;
  const rules = configuration.rules.filter((rule) => rule.active);
  const extras = configuration.extras.filter((extra) => extra.active);
  if (rules.length === 0) {
    return (
      <div className="space-y-4 rounded-xl border p-5">
        <p className="font-medium">
          Set up carpet prices before creating an order.
        </p>
        <p className="text-sm text-muted-foreground">
          Add at least one category and cleaning-method rate in Pricing. Orders
          use those saved rates; prices are never accepted from the browser.
        </p>
        {can("carpets.configure") ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              onCancel();
              onGoPricing();
            }}
          >
            Configure pricing
          </Button>
        ) : null}
      </div>
    );
  }

  const pricingOptions = Object.fromEntries(
    rules.map((rule) => [rule._id, `${rule.category} · ${rule.method}`]),
  );
  const estimates = watchedCarpets.map((carpet) => {
    const rule = rules.find((item) => item._id === carpet.pricingRuleId);
    const length = Number(carpet.length);
    const width = Number(carpet.width);
    if (
      !rule ||
      !Number.isFinite(length) ||
      !Number.isFinite(width) ||
      length <= 0 ||
      width <= 0
    ) {
      return { area: 0, totalCents: 0 };
    }
    const area = areaInSquareMeters(length, width, carpet.unit);
    const cleaning = cleaningPriceCents(
      area,
      rule.rateCentsPerSquareMeter,
      rule.minimumChargeCents,
    );
    const extraCents = extras
      .filter((extra) => carpet.extraIds.includes(extra._id))
      .reduce((sum, extra) => sum + extra.priceCents, 0);
    return { area, totalCents: cleaning + extraCents };
  });
  const itemsSubtotal = estimates.reduce(
    (sum, item) => sum + item.totalCents,
    0,
  );
  const minimumAdjustment = itemsSubtotal
    ? Math.max(configuration.settings.minimumOrderCents - itemsSubtotal, 0)
    : 0;
  const transportCents = chargeTransport
    ? configuration.settings.transportFeeCents
    : 0;
  const estimateTotal = Math.max(
    itemsSubtotal + minimumAdjustment + transportCents - discountCents,
    0,
  );

  const submit = handleSubmit(async (values) => {
    if (customer.kind === "none")
      return void toast.error("Choose or add the customer");
    const parsedDiscount = parseMoney(values.discount) ?? 0;
    try {
      const orderId = await create({
        branchId,
        customer:
          customer.kind === "existing"
            ? { kind: "existing", customerId: customer.customerId }
            : {
                kind: "new",
                fullName: customer.fullName,
                phone: customer.phone,
              },
        pickupLocation: values.pickupLocation,
        deliveryLocation: values.deliveryLocation,
        pickupDate: values.pickupDate,
        expectedCompletionDate: values.expectedCompletionDate,
        instructions: values.instructions || undefined,
        chargeTransport: values.chargeTransport,
        discountCents: parsedDiscount,
        discountReason: values.discountReason || undefined,
        carpets: values.carpets.map((carpet) => ({
          description: carpet.description,
          color: carpet.color || undefined,
          condition: carpet.condition || undefined,
          length: Number(carpet.length),
          width: Number(carpet.width),
          unit: carpet.unit,
          pricingRuleId: carpet.pricingRuleId as Id<"carpetPricingRules">,
          extraIds: carpet.extraIds as Id<"carpetExtras">[],
        })),
      });
      toast.success("Carpet order registered");
      onCreated(orderId);
    } catch (error) {
      toast.error(errorMessage(error, "Could not create the carpet order"));
    }
  });

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {can("branches.all") && branches.length > 1 ? (
        <SelectField
          label="Branch"
          value={branchId}
          options={Object.fromEntries(
            branches
              .filter((branch) => branch.active)
              .map((branch) => [branch._id, branch.name]),
          )}
          onChange={(value) => setBranchId(value as Id<"branches">)}
          disabled={watchedCarpets.some(
            (carpet) =>
              carpet.description ||
              carpet.length ||
              carpet.width ||
              carpet.pricingRuleId,
          )}
        />
      ) : null}
      <Section title="Customer">
        <CustomerPicker value={customer} onChange={setCustomer} />
      </Section>
      <Section title="Pickup and delivery">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Pickup location"
            placeholder="Street, area, building"
            error={form.formState.errors.pickupLocation?.message}
            {...register("pickupLocation")}
          />
          <TextField
            label="Delivery location"
            placeholder="Street, area, building"
            error={form.formState.errors.deliveryLocation?.message}
            {...register("deliveryLocation")}
          />
          <TextField
            label="Pickup date"
            type="date"
            error={form.formState.errors.pickupDate?.message}
            {...register("pickupDate")}
          />
          <TextField
            label="Expected completion"
            type="date"
            error={form.formState.errors.expectedCompletionDate?.message}
            {...register("expectedCompletionDate")}
          />
        </div>
        <Field>
          <FieldLabel htmlFor="carpet-instructions">
            Pickup or cleaning instructions
          </FieldLabel>
          <Textarea
            id="carpet-instructions"
            rows={2}
            {...register("instructions")}
          />
        </Field>
      </Section>
      <Section title="Carpets and measurements">
        <div className="space-y-3">
          {fields.map((field, index) => {
            const carpet = watchedCarpets[index] ?? emptyCarpet;
            const estimate = estimates[index];
            return (
              <div key={field.id} className="space-y-4 rounded-xl border p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-medium">Carpet {index + 1}</p>
                  {fields.length > 1 ? (
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => remove(index)}
                    >
                      <Trash2 />
                      <span className="sr-only">Remove carpet {index + 1}</span>
                    </Button>
                  ) : null}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    label="Description"
                    placeholder="Living room rug"
                    error={
                      form.formState.errors.carpets?.[index]?.description
                        ?.message
                    }
                    {...register(`carpets.${index}.description`)}
                  />
                  <Controller
                    control={control}
                    name={`carpets.${index}.pricingRuleId`}
                    render={({ field: input }) => (
                      <SelectField
                        label="Carpet category and cleaning method"
                        value={input.value}
                        options={pricingOptions}
                        onChange={input.onChange}
                        error={
                          form.formState.errors.carpets?.[index]?.pricingRuleId
                            ?.message
                        }
                      />
                    )}
                  />
                  <TextField
                    label="Color"
                    placeholder="Grey"
                    {...register(`carpets.${index}.color`)}
                  />
                  <TextField
                    label="Condition on arrival"
                    placeholder="Existing stains or damage"
                    {...register(`carpets.${index}.condition`)}
                  />
                  <TextField
                    label="Length"
                    inputMode="decimal"
                    error={
                      form.formState.errors.carpets?.[index]?.length?.message
                    }
                    {...register(`carpets.${index}.length`)}
                  />
                  <div className="grid grid-cols-[1fr_8rem] gap-3">
                    <TextField
                      label="Width"
                      inputMode="decimal"
                      error={
                        form.formState.errors.carpets?.[index]?.width?.message
                      }
                      {...register(`carpets.${index}.width`)}
                    />
                    <Controller
                      control={control}
                      name={`carpets.${index}.unit`}
                      render={({ field: input }) => (
                        <SelectField
                          label="Unit"
                          value={input.value}
                          onChange={input.onChange}
                          options={{ m: "Metres", ft: "Feet" }}
                        />
                      )}
                    />
                  </div>
                </div>
                {extras.length > 0 ? (
                  <Controller
                    control={control}
                    name={`carpets.${index}.extraIds`}
                    render={({ field: input }) => (
                      <fieldset className="space-y-2">
                        <legend className="text-sm font-medium">
                          Treatments and special handling
                        </legend>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {extras.map((extra) => (
                            <label
                              key={extra._id}
                              className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm"
                            >
                              <Checkbox
                                checked={input.value.includes(extra._id)}
                                onCheckedChange={(checked) =>
                                  input.onChange(
                                    checked === true
                                      ? [...input.value, extra._id]
                                      : input.value.filter(
                                          (id) => id !== extra._id,
                                        ),
                                  )
                                }
                              />
                              <span className="min-w-0 flex-1">
                                {extra.name}
                              </span>
                              <span className="font-mono text-xs text-muted-foreground">
                                {money(extra.priceCents)}
                              </span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    )}
                  />
                ) : null}
                <p className="text-right font-mono text-sm text-muted-foreground">
                  {estimate.area > 0
                    ? `${estimate.area.toFixed(2)} m² · ${money(estimate.totalCents)}`
                    : "Enter dimensions and choose a price rule"}
                </p>
              </div>
            );
          })}
        </div>
        <Button
          type="button"
          variant="secondary"
          onClick={() => append({ ...emptyCarpet })}
        >
          <Plus />
          Add another carpet
        </Button>
      </Section>
      <Section title="Quote summary">
        <Controller
          control={control}
          name="chargeTransport"
          render={({ field }) => (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={field.value}
                onCheckedChange={(checked) => field.onChange(checked === true)}
              />
              Include standard transport charge (
              {money(configuration.settings.transportFeeCents)})
            </label>
          )}
        />
        {can("carpets.discount") ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Discount"
              inputMode="decimal"
              error={form.formState.errors.discount?.message}
              {...register("discount")}
            />
            {discountCents > 0 ? (
              <TextField
                label="Reason for discount"
                error={form.formState.errors.discountReason?.message}
                {...register("discountReason")}
              />
            ) : null}
          </div>
        ) : null}
        <div className="space-y-2 border-t pt-3 text-sm">
          <div className="flex justify-between">
            <span>Carpets and selected charges</span>
            <span className="font-mono">{money(itemsSubtotal)}</span>
          </div>
          {minimumAdjustment > 0 ? (
            <div className="flex justify-between">
              <span>Minimum order adjustment</span>
              <span className="font-mono">{money(minimumAdjustment)}</span>
            </div>
          ) : null}
          {transportCents > 0 ? (
            <div className="flex justify-between">
              <span>Transport</span>
              <span className="font-mono">{money(transportCents)}</span>
            </div>
          ) : null}
          {discountCents > 0 ? (
            <div className="flex justify-between text-muted-foreground">
              <span>Discount</span>
              <span className="font-mono">−{money(discountCents)}</span>
            </div>
          ) : null}
          <div className="flex justify-between border-t pt-2 text-base font-semibold">
            <span>Estimated total</span>
            <span className="font-mono">{money(estimateTotal)}</span>
          </div>
          <p className="text-xs text-muted-foreground">
            The final amount is recalculated and validated by Convex when the
            order is saved.
          </p>
        </div>
      </Section>
      <div className="sticky bottom-0 flex justify-end gap-2 rounded-xl border bg-card p-3 shadow-lg">
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting ? <Spinner /> : null}
          Register order
        </Button>
      </div>
    </form>
  );
}
