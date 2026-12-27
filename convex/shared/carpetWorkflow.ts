export const DEFAULT_CARPET_STAGES = [
  { key: "received", name: "Received" },
  { key: "inspection", name: "Inspection" },
  { key: "cleaning", name: "Cleaning" },
  { key: "drying", name: "Drying" },
  { key: "finishing", name: "Finishing" },
  { key: "quality_check", name: "Quality Check" },
  { key: "ready", name: "Ready" },
] as const;

export type CarpetQualityResult = "pass" | "fail" | "not_applicable";

export type CarpetQualityChecklist = {
  cleanliness: CarpetQualityResult;
  stains: CarpetQualityResult;
  dryness: CarpetQualityResult;
  odor: CarpetQualityResult;
  edges: CarpetQualityResult;
};

export const CARPET_QUALITY_CHECKS = [
  { key: "cleanliness", label: "Cleanliness" },
  { key: "stains", label: "Stains" },
  { key: "dryness", label: "Dryness" },
  { key: "odor", label: "Odor" },
  { key: "edges", label: "Edges" },
] as const satisfies readonly {
  key: keyof CarpetQualityChecklist;
  label: string;
}[];
