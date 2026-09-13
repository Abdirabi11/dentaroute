/**
 * Pure mapping from a tooth's condition + procedures to the treatment flags
 * the chart draws (missing / implant / crown / veneer / root canal /
 * filling), and from those flags to draw colors. No React import — shared
 * by the web chart and the PDF chart, same as `geometry.ts`.
 *
 * "Pre-Treatment" vs "Treatment Plan" isn't a second parallel dataset here —
 * it's our existing condition-vs-procedures split (CLAUDE.md's core domain
 * rule) viewed two ways: pre-treatment flags come from `conditions` alone
 * (what's already true in the mouth — a tooth can carry several findings at
 * once); the treatment-plan view layers the planned `procedures` on top.
 */
import type { PlanTooth, ProcedureType, ToothCondition } from "@/lib/types";

export type TreatmentKey =
  | "missing"
  | "implant"
  | "crown"
  | "veneer"
  | "rootcanal"
  | "filling"
  | "decayed"
  | "fractured";

export interface ToothFlags {
  missing: boolean;
  implant: boolean;
  crown: boolean;
  veneer: boolean;
  rootcanal: boolean;
  filling: boolean;
  /** Pure findings (from `condition`, not a billable procedure) — see conditionFlags. */
  decayed: boolean;
  fractured: boolean;
}

const EMPTY_FLAGS: ToothFlags = {
  missing: false,
  implant: false,
  crown: false,
  veneer: false,
  rootcanal: false,
  filling: false,
  decayed: false,
  fractured: false,
};

/** Flags derivable from a single condition — one finding's contribution to the picture. */
export function conditionFlags(condition: ToothCondition | undefined): ToothFlags {
  switch (condition) {
    case "MISSING":
      return { ...EMPTY_FLAGS, missing: true };
    case "EXISTING_IMPLANT":
      return { ...EMPTY_FLAGS, implant: true };
    case "EXISTING_CROWN":
    case "EXISTING_BRIDGE":
      return { ...EMPTY_FLAGS, crown: true };
    case "ROOT_CANAL_TREATED":
      return { ...EMPTY_FLAGS, rootcanal: true };
    case "DECAYED":
      return { ...EMPTY_FLAGS, decayed: true };
    case "FRACTURED":
      return { ...EMPTY_FLAGS, fractured: true };
    default:
      return { ...EMPTY_FLAGS };
  }
}

/**
 * Flags derivable from every simultaneous condition — the pre-treatment
 * picture. A tooth can be charted as both Decayed and Fractured at once, so
 * this unions each condition's own flags rather than picking a single case.
 */
export function conditionsFlags(conditions: ToothCondition[]): ToothFlags {
  const flags = { ...EMPTY_FLAGS };
  for (const condition of conditions) {
    const single = conditionFlags(condition);
    for (const key of Object.keys(flags) as (keyof ToothFlags)[]) {
      if (single[key]) flags[key] = true;
    }
  }
  return flags;
}

const PROCEDURE_FLAG: Partial<Record<ProcedureType, TreatmentKey>> = {
  IMPLANT: "implant",
  CROWN: "crown",
  BRIDGE: "crown",
  ABUTMENT: "crown",
  VENEER: "veneer",
  ROOT_CANAL: "rootcanal",
  FILLING: "filling",
};

/**
 * Full picture: condition flags with planned procedures layered on top. Only
 * for drawing the tooth's SVG graphic, which should show the combined
 * existing + planned picture regardless of which tab is open.
 *
 * A tooth charted MISSING must still show a planned Implant or Crown — that
 * restoration is exactly what fills the missing void, clinically — so the
 * procedure loop always runs here, even over a missing tooth, and an
 * implant/crown procedure then clears the `missing` flag so the SVG draws
 * the restoration instead of the empty ghost outline. This override is
 * local to the graphic: the underlying condition is untouched, so
 * `treatmentPlanPanelFlags` (and the store) still correctly know the tooth
 * is missing.
 */
export function fullFlags(tooth: PlanTooth | undefined): ToothFlags {
  const flags = conditionsFlags(tooth?.conditions ?? []);
  if (!tooth) return flags;

  for (const procedure of tooth.procedures) {
    const key = PROCEDURE_FLAG[procedure.procedureType];
    if (key) flags[key] = true;
  }

  if (flags.implant || flags.crown) flags.missing = false;

  return flags;
}

/**
 * Treatment Plan tab's pill row and "selected tooth" summary, and the
 * shared source of truth for both the web chart's and the PDF chart's
 * "Missing" tally: planned procedures only. `crown`, `implant` and
 * `rootcanal` are shared flag keys between a pre-treatment condition
 * (EXISTING_CROWN, EXISTING_IMPLANT, ROOT_CANAL_TREATED) and a billable
 * procedure (CROWN, IMPLANT, ROOT_CANAL) — `fullFlags` deliberately unions
 * both for the tooth graphic, but that same union must never drive the
 * Treatment Plan tab's buttons/summary, or an *existing* crown charted in
 * Pre-Treatment would show as a *planned* one the instant you switch tabs.
 * `missing` starts from `conditions`, since Missing is toggled from this
 * tab too and isn't a procedure — but a planned Implant/Crown/Bridge/
 * Abutment replaces the missing tooth, so it's cleared the same way
 * `fullFlags` already clears it for the tooth graphic, keeping the
 * "Missing" count from double-counting a tooth that's about to be filled.
 */
export function treatmentPlanPanelFlags(tooth: PlanTooth | undefined): ToothFlags {
  const flags = { ...EMPTY_FLAGS };
  if (!tooth) return flags;
  flags.missing = tooth.conditions.includes("MISSING");
  for (const procedure of tooth.procedures) {
    const key = PROCEDURE_FLAG[procedure.procedureType];
    if (key) flags[key] = true;
  }
  if (flags.implant || flags.crown) flags.missing = false;
  return flags;
}

/**
 * Which treatment pills apply to a given chart view. Pre-Treatment shows the
 * full picture — every finding and every existing restoration — so the
 * coordinator sees the whole mouth at a glance. Treatment Plan strictly shows
 * only billable procedure pills: `decayed`, `fractured` and `missing` are
 * never billable line items, so they must never render (or count) there —
 * that's the fix for pills/counters leaking between tabs.
 */
export function availableKeys(view: "pre" | "plan"): TreatmentKey[] {
  return view === "pre"
    ? ["crown", "veneer", "implant", "rootcanal", "filling", "decayed", "fractured", "missing"]
    : ["crown", "veneer", "implant", "rootcanal", "filling"];
}

export const ENAMEL = "#F1EEE4";
export const ENAMEL_LINE = "#A4AFBD";
export const ROOT_FILL = "#F3C9A6";
export const ROOT_LINE = "#C9885C";
export const CANAL_IDLE = "#DCCBB4";
export const CANAL_TX = "#E4572E";

// Solid (not translucent) by design: @react-pdf/renderer's <Path fill="rgba(...)">
// drops the alpha channel and paints a wrong, fully-opaque color instead — verified
// against the existing veneer overlay below, which hits the same bug in the PDF
// output. This is a flat pre-blend of the core brown over the enamel background
// (ENAMEL) at ~40% strength, so web and PDF render identically either way.
export const DECAY_HALO_FILL = "#B5A694";
export const DECAY_CORE_FILL = "#3B2313";
export const DECAY_CORE_STROKE = "#1F1208";
export const FRACTURE_CRACK_STROKE = "#2A2A2E";
export const FRACTURE_CHIP_FILL = "#C9AE86";
export const FRACTURE_CHIP_STROKE = "#7A5A34";

export const TREATMENT_META: Record<TreatmentKey, { label: string; swatch: string; edge: string }> = {
  crown: { label: "Crown", swatch: "#EAF7FA", edge: "#0B1F3A" },
  veneer: { label: "Veneer Laminate", swatch: "rgba(43,179,200,.28)", edge: "#2BB3C8" },
  implant: { label: "Implant", swatch: "#98A3B2", edge: "#5B6675" },
  rootcanal: { label: "Root Canal", swatch: "#E4572E", edge: "#B33F1F" },
  filling: { label: "Filling / Bonding", swatch: "#3B82F6", edge: "#1D4ED8" },
  missing: { label: "Missing", swatch: "transparent", edge: "#C2CEDD" },
  decayed: { label: "Decayed (Caries)", swatch: DECAY_CORE_FILL, edge: DECAY_CORE_STROKE },
  fractured: { label: "Fractured", swatch: FRACTURE_CHIP_FILL, edge: FRACTURE_CHIP_STROKE },
};

export interface ToothVisual {
  flags: ToothFlags;
  showAnatomy: boolean;
  crownFill: string;
  crownStroke: string;
  crownStrokeWidth: number;
  canalStroke: string;
  canalStrokeWidth: number;
  label: string;
}

/** The 6 pill-driven flags, in display order — `decayed`/`fractured` are findings, not pills (see below). */
const TREATMENT_KEYS: TreatmentKey[] = ["missing", "implant", "crown", "veneer", "rootcanal", "filling"];

export function computeToothVisual(fdiNumber: number, flags: ToothFlags): ToothVisual {
  const names = TREATMENT_KEYS.filter((k) => flags[k]).map((k) => TREATMENT_META[k].label);
  if (flags.decayed) names.push("Decayed");
  if (flags.fractured) names.push("Fractured");

  return {
    flags,
    showAnatomy: !flags.missing,
    crownFill: flags.crown ? "#DEF0F7" : ENAMEL,
    crownStroke: flags.crown ? "#0B1F3A" : ENAMEL_LINE,
    crownStrokeWidth: flags.crown ? 1.5 : 0.9,
    canalStroke: flags.rootcanal ? CANAL_TX : CANAL_IDLE,
    canalStrokeWidth: flags.rootcanal ? 2.4 : 1.2,
    label: `Tooth ${fdiNumber}${names.length ? ` — ${names.join(", ")}` : " — sound"}`,
  };
}
