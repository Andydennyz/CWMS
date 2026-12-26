import { z } from "zod";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { VehicleSize } from "@/convex/shared/carWash.ts";
import { moneyInput, parseMoney } from "@/convex/shared/money.ts";

const isMoney = (value: string) => parseMoney(value) !== null;

export const serviceSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a name"),
    description: z.string(),
    kind: z.enum(["service", "package", "addon"]),
    pricing: z.enum(["fixed", "by_size"]),
    price: z.string(),
    sizePrices: z.record(z.string(), z.string()),
    duration: z.string().regex(/^\d{1,4}$/, "Minutes"),
    includes: z.array(z.string()),
    commissionType: z.enum(["none", "fixed", "percent"]),
    commissionValue: z.string(),
    active: z.boolean(),
  })
  .superRefine((values, ctx) => {
    const issue = (path: string[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });
    if (values.pricing === "fixed") {
      if (!isMoney(values.price)) issue(["price"], "Enter a price");
    } else {
      const filled = Object.entries(values.sizePrices).filter(([, v]) => v.trim());
      if (filled.length === 0) issue(["price"], "Price at least one size");
      for (const [key, value] of filled) {
        if (!isMoney(value)) issue(["sizePrices", key], "Invalid amount");
      }
    }
    if (values.commissionType !== "none" && !isMoney(values.commissionValue)) {
      issue(["commissionValue"], "Enter a number");
    }
    if (values.commissionType === "percent" && Number(values.commissionValue) > 100) {
      issue(["commissionValue"], "Up to 100");
    }
  });

export type ServiceValues = z.infer<typeof serviceSchema>;

export function serviceDefaults(
  service: Doc<"washServices"> | undefined,
  sizes: VehicleSize[],
): ServiceValues {
  return {
    name: service?.name ?? "",
    description: service?.description ?? "",
    kind: service?.kind ?? "service",
    pricing: service?.pricing ?? "by_size",
    price: service?.priceCents !== undefined ? moneyInput(service.priceCents) : "",
    sizePrices: Object.fromEntries(
      sizes.map((s) => {
        const cents = service?.sizePrices?.[s.key];
        return [s.key, cents === undefined ? "" : moneyInput(cents)];
      }),
    ),
    duration: String(service?.durationMinutes ?? 30),
    includes: service?.includes ?? [],
    commissionType: service?.commissionType ?? "none",
    // Percentages are stored in hundredths, which reads the same as cents.
    commissionValue: service && service.commissionType !== "none" ? moneyInput(service.commissionValue) : "",
    active: service?.active ?? true,
  };
}

export function servicePayload(values: ServiceValues) {
  const sizePrices = Object.entries(values.sizePrices).flatMap(([key, value]) => {
    const cents = parseMoney(value);
    return cents === null ? [] : [[key, cents] as const];
  });
  return {
    name: values.name,
    description: values.description || undefined,
    kind: values.kind,
    pricing: values.pricing,
    priceCents: values.pricing === "fixed" ? (parseMoney(values.price) ?? undefined) : undefined,
    sizePrices: values.pricing === "by_size" ? Object.fromEntries(sizePrices) : undefined,
    durationMinutes: Number(values.duration),
    includes: values.includes as Id<"washServices">[],
    commissionType: values.commissionType,
    commissionValue: parseMoney(values.commissionValue) ?? 0,
    active: values.active,
  };
}
