import type { ProcedureType } from "@/lib/types";

/**
 * Single source of truth for `CatalogItem.visualType`'s vocabulary — the
 * create form's dropdown and the treatments list's display label both read
 * from this, so they can't drift apart. Values match `lib/fdi/tooth-visuals
 * .ts`'s `TreatmentKey` vocabulary (crown/veneer/implant/rootcanal/filling)
 * plus `"none"` for a non-visual, schedule-only treatment — not wired to
 * that module itself (this catalog is standalone infrastructure), just
 * sharing the same names so it lines up with `PROCEDURE_TYPE_TO_VISUAL_TYPE`
 * below, which is the actual integration point.
 */
export const VISUAL_TYPE_OPTIONS = [
  { value: "crown", label: "Crown" },
  { value: "veneer", label: "Veneer Laminate" },
  { value: "implant", label: "Implant" },
  { value: "rootcanal", label: "Root Canal" },
  { value: "filling", label: "Filling / Bonding" },
  { value: "none", label: "Non-Visual / Schedule Only" },
] as const;

export type VisualType = (typeof VISUAL_TYPE_OPTIONS)[number]["value"];

export const VISUAL_TYPE_VALUES: readonly string[] = VISUAL_TYPE_OPTIONS.map((option) => option.value);

export const VISUAL_TYPE_LABELS: Record<string, string> = Object.fromEntries(
  VISUAL_TYPE_OPTIONS.map((option) => [option.value, option.label]),
);

/**
 * The Offer Builder's catalog `<select>` (components/offer/ToothEditor.tsx)
 * only offers `CatalogItem`s whose `visualType` matches the tooth's current
 * `ProcedureType` — e.g. an IMPLANT procedure only lists `visualType ===
 * "implant"` items. Not every `ProcedureType` has a corresponding
 * `visualType` (only the five the builder's own toggle grid exposes do);
 * one without an entry here simply shows no catalog matches, just the
 * "Custom / Manual Entry" fallback.
 */
export const PROCEDURE_TYPE_TO_VISUAL_TYPE: Partial<Record<ProcedureType, VisualType>> = {
  IMPLANT: "implant",
  CROWN: "crown",
  VENEER: "veneer",
  ROOT_CANAL: "rootcanal",
  FILLING: "filling",
};
