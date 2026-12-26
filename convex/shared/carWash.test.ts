import { describe, expect, it } from "vitest";
import { commissionFor, type CommissionScheme } from "./carWash";
import { parseMoney } from "./money";

const items = [
  { priceCents: 50_000, commissionType: "percent" as const, commissionValue: 1000 },
  { priceCents: 20_000, commissionType: "fixed" as const, commissionValue: 3_000 },
];
const scheme = (mode: CommissionScheme["mode"]): CommissionScheme => ({
  mode,
  percentBps: 1500,
  perVehicleCents: 8_000,
});

describe("commissionFor", () => {
  it("applies each business method", () => {
    const base = { items, totalCents: 70_000 };
    expect(commissionFor({ ...base, scheme: scheme("none") })).toBe(0);
    expect(commissionFor({ ...base, scheme: scheme("percent") })).toBe(10_500);
    expect(commissionFor({ ...base, scheme: scheme("per_vehicle") })).toBe(8_000);
    expect(commissionFor({ ...base, scheme: scheme("per_service") })).toBe(8_000);
  });

  it("shrinks percentage commission with a discount but not fixed amounts", () => {
    expect(commissionFor({ items, totalCents: 35_000, scheme: scheme("per_service") })).toBe(5_500);
  });

  it("lets a personal rate override the business method", () => {
    const base = { items, totalCents: 70_000, scheme: scheme("per_vehicle") };
    expect(commissionFor({ ...base, rate: { mode: "percent", value: 2000 } })).toBe(14_000);
    expect(commissionFor({ ...base, rate: { mode: "none", value: 0 } })).toBe(0);
  });
});

describe("parseMoney", () => {
  it("reads amounts into exact cents and rejects anything else", () => {
    expect(parseMoney("1,500.50")).toBe(150_050);
    expect(parseMoney("0.29")).toBe(29);
    for (const bad of ["", "-5", "1.999", "12abc", "1e3"]) expect(parseMoney(bad)).toBeNull();
  });
});
