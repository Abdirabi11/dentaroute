import type { ToothCondition } from "@/lib/types";

/** Fill colors keyed by observed condition, shared by web and PDF renderers. */
export const CONDITION_COLORS: Record<ToothCondition, string> = {
  HEALTHY: "#e5e7eb",
  DECAYED: "#b45309",
  MISSING: "#ffffff",
  FRACTURED: "#f59e0b",
  IMPACTED: "#7c3aed",
  EXISTING_IMPLANT: "#0891b2",
  EXISTING_CROWN: "#eab308",
  EXISTING_BRIDGE: "#ca8a04",
  ROOT_CANAL_TREATED: "#dc2626",
  PERIODONTAL_DISEASE: "#991b1b",
};

export const UNTRACKED_TOOTH_COLOR = "#f9fafb";
export const TOOTH_STROKE_COLOR = "#334155";
export const SELECTED_TOOTH_STROKE_COLOR = "#0f172a";
