// Pure car wash rules shared by the server (which decides) and the UI (which previews).

export type Stage = { key: string; label: string; enabled: boolean };

/** Stages that carry business rules, so they can be renamed but not switched off. */
export const CORE_STAGES: string[] = ["checked_in", "washing", "inspection", "ready", "collected"];

export const DEFAULT_STAGES: Stage[] = [
  { key: "checked_in", label: "Checked in", enabled: true },
  { key: "waiting", label: "Waiting", enabled: true },
  { key: "assigned", label: "Assigned", enabled: true },
  { key: "washing", label: "Washing", enabled: true },
  { key: "detailing", label: "Detailing", enabled: true },
  { key: "inspection", label: "Quality inspection", enabled: true },
  { key: "ready", label: "Ready", enabled: true },
  { key: "completed", label: "Completed", enabled: true },
  { key: "collected", label: "Collected", enabled: true },
];

export type VehicleSize = { key: string; label: string };

export const DEFAULT_SIZES: VehicleSize[] = [
  { key: "motorcycle", label: "Motorcycle" },
  { key: "saloon", label: "Saloon" },
  { key: "suv", label: "SUV" },
  { key: "pickup", label: "Pickup" },
  { key: "van", label: "Van or minibus" },
  { key: "truck", label: "Truck" },
];

export type CommissionScheme = {
  mode: "none" | "per_service" | "percent" | "per_vehicle";
  percentBps: number; // hundredths of a percent: 1000 = 10%
  perVehicleCents: number;
};

export const DEFAULT_COMMISSION: CommissionScheme = {
  mode: "none",
  percentBps: 0,
  perVehicleCents: 0,
};

/** A custom rate for one attendant; `value` is basis points or cents. */
export type CommissionRate = { mode: "none" | "percent" | "per_vehicle"; value: number };

export const SERVICE_KINDS = { service: "Service", package: "Package", addon: "Add-on" } as const;

export const PAYMENT_METHODS = {
  cash: "Cash",
  mpesa: "M-Pesa",
  bank: "Bank transfer",
  card: "Card",
} as const;

export type PaymentMethod = keyof typeof PAYMENT_METHODS;

export const PAYMENT_STATUSES = {
  unpaid: "Unpaid",
  partial: "Part paid",
  paid: "Paid",
  credit: "On credit",
} as const;

export type PaymentStatus = keyof typeof PAYMENT_STATUSES;

export const normalizePlate = (plate: string) => plate.toUpperCase().replace(/[^A-Z0-9]/g, "");

export function priceFor(
  service: { pricing: "fixed" | "by_size"; priceCents?: number; sizePrices?: Record<string, number> },
  size: string,
): number | undefined {
  return service.pricing === "fixed" ? service.priceCents : service.sizePrices?.[size];
}

export function paymentStatusOf(total: number, paid: number, onCredit: boolean): PaymentStatus {
  if (paid >= total) return "paid";
  if (onCredit) return "credit";
  return paid > 0 ? "partial" : "unpaid";
}

export function commissionFor(input: {
  items: Array<{ priceCents: number; commissionType: "none" | "fixed" | "percent"; commissionValue: number }>;
  totalCents: number;
  scheme: CommissionScheme;
  rate?: CommissionRate;
}): number {
  const { items, totalCents, scheme, rate } = input;
  const percent = (amount: number, bps: number) => Math.round((amount * bps) / 10_000);

  if (rate) {
    if (rate.mode === "percent") return percent(totalCents, rate.value);
    return rate.mode === "per_vehicle" ? rate.value : 0;
  }
  switch (scheme.mode) {
    case "none":
      return 0;
    case "percent":
      return percent(totalCents, scheme.percentBps);
    case "per_vehicle":
      return scheme.perVehicleCents;
    case "per_service": {
      const subtotal = items.reduce((sum, item) => sum + item.priceCents, 0);
      // A discount reduces percentage commission in proportion.
      const factor = subtotal > 0 ? totalCents / subtotal : 0;
      return items.reduce((sum, item) => {
        if (item.commissionType === "fixed") return sum + item.commissionValue;
        if (item.commissionType === "percent") {
          return sum + percent(item.priceCents * factor, item.commissionValue);
        }
        return sum;
      }, 0);
    }
  }
}

export const stageIndex = (stages: Stage[], key: string) => stages.findIndex((s) => s.key === key);

export const stageLabel = (stages: Stage[], key: string) =>
  stages.find((s) => s.key === key)?.label ?? key;

export const sizeLabel = (sizes: VehicleSize[], key: string) =>
  sizes.find((s) => s.key === key)?.label ?? key;

/** The next switched-on stage after `current`. */
export function nextStage(stages: Stage[], current: string): Stage | undefined {
  return stages.slice(stageIndex(stages, current) + 1).find((s) => s.enabled);
}

/**
 * The stage a "move on" button leads to. Inspection is left through pass or
 * fail, and collection only through release, so neither has one.
 */
export function advanceTarget(stages: Stage[], current: string): Stage | undefined {
  if (current === "inspection") return undefined;
  const next = nextStage(stages, current);
  return next?.key === "collected" ? undefined : next;
}
