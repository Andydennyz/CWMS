import type { carpetMeasurementUnit } from "../schema/carpet";
import type { Infer } from "convex/values";

export type CarpetMeasurementUnit = Infer<typeof carpetMeasurementUnit>;

const SQ_FEET_TO_SQ_METERS = 0.09290304;

export function areaInSquareMeters(
  length: number,
  width: number,
  unit: CarpetMeasurementUnit,
): number {
  const factor = unit === "ft" ? SQ_FEET_TO_SQ_METERS : 1;
  return Math.round(length * width * factor * 10_000) / 10_000;
}

export function cleaningPriceCents(
  areaSquareMeters: number,
  rateCentsPerSquareMeter: number,
  minimumChargeCents: number,
): number {
  return Math.max(
    Math.round(areaSquareMeters * rateCentsPerSquareMeter),
    minimumChargeCents,
  );
}
