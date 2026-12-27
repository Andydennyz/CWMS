import { v } from "convex/values";

const carpetQualityResult = v.union(
  v.literal("pass"),
  v.literal("fail"),
  v.literal("not_applicable"),
);

export const carpetQualityChecklist = v.object({
  cleanliness: carpetQualityResult,
  stains: carpetQualityResult,
  dryness: carpetQualityResult,
  odor: carpetQualityResult,
  edges: carpetQualityResult,
});
