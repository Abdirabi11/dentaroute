/**
 * Groups a visit's flat procedure line items into condensed Treatment
 * Schedule rows — one row per distinct procedure *per jaw* (its display
 * label, split by upper/lower arch), every tooth it's charted on folded
 * into a single formatted range string, quantity and total summed across
 * every tooth in that arch. A 16-tooth full-arch restoration collapses from
 * 16 rows to 1 (not 32 teeth across both arches into one dense row), instead
 * of spanning several pages of the offer one tooth at a time.
 *
 * Also exports `groupConditions` (below), the same range-formatting idea
 * applied to baseline *findings* (`PlanTooth.conditions`) instead of
 * planned procedures, for the Clinical Assessment page's conditions table.
 *
 * Pure, no React/react-pdf import — shared by the web Treatment Schedule
 * (components/offer/VisitPricingTable.tsx) and the PDF's
 * (lib/pdf/OfferDocument.tsx), so the two can never disagree on totals.
 */
import { isUpperArch } from "./fdi/constants";
import { lineTotalMinor } from "./pricing";
import { PROCEDURE_LABELS } from "./procedure-labels";
import type { PdfTranslator } from "./pdf/get-pdf-translator";
import type { PlanTooth, Procedure, ProcedureType, ToothCondition } from "./types";

/** A procedure line item with the tooth it's charted on folded in — the
 * shape both call sites already `flatMap` their per-tooth `procedures` into. */
export type ProcedureLineItem = Procedure & { fdiNumber: number };

export interface GroupedProcedureRow {
  /** The group's display label — unique per row, safe as a React list key. */
  key: string;
  label: string;
  /** `label`'s two halves, exposed separately for the Arabic PDF only — a
   * translated arch title ("علوي") directly against a possibly-Latin
   * description (a staff-typed procedure name) needs to render as two
   * sibling `<Text>`s, not one bidi-resolved string (see lib/pdf/bidi.tsx's
   * doc comment) — `label` itself stays exactly `"{archLabel} - {
   * procedureDisplayLabel}"` for every existing "en"/"tr"/web-UI consumer. */
  archLabel: string;
  procedureDisplayLabel: string;
  procedureType: ProcedureType;
  /** Every tooth this label was charted on, ascending, deduped. */
  fdiNumbers: number[];
  /** `fdiNumbers` formatted as compact ranges, e.g. "11-14, 21". */
  teethLabel: string;
  quantity: number;
  totalMinor: number;
}

// `item.description` is free text a clinic staff member typed for this
// specific procedure (see the create-treatment form's placeholder) — never
// translated, by design: it's clinical data, not app copy, the same way a
// patient's name isn't. Only the *fallback* (`PROCEDURE_LABELS`, a fixed
// catalog of 12 procedure types) is translatable, via `t` when given —
// `VisitPricingTable.tsx` (web UI) calls this with no `t` and keeps getting
// today's English `PROCEDURE_LABELS` exactly as before.
function displayLabel(item: Pick<Procedure, "description" | "procedureType">, t?: PdfTranslator): string {
  if (item.description) return item.description;
  if (t) return t(`procedureLabels.${item.procedureType}`);
  return PROCEDURE_LABELS[item.procedureType] || item.procedureType;
}

/** "Upper" for FDI quadrants 1-2 (maxillary), "Lower" for 3-4 (mandibular). */
function archTitle(fdiNumber: number, t?: PdfTranslator): string {
  const isUpper = isUpperArch(fdiNumber);
  if (t) return isUpper ? t("archTitle.upper") : t("archTitle.lower");
  return isUpper ? "Upper" : "Lower";
}

/**
 * Formats a list of FDI tooth numbers as comma-separated runs, collapsing
 * 2-or-more consecutive numbers into a "start-end" range (e.g.
 * `[11,12,13,14,21]` -> `"11-14, 21"`). Plain numeric adjacency is safe here
 * without any quadrant-aware logic: FDI numbers climb strictly
 * quadrant-by-quadrant (11-18, 21-28, 31-38, 41-48), so the last tooth of
 * one quadrant and the first of the next are never numerically adjacent
 * (18 -> 21 is a jump of 3) — a run only ever forms within one quadrant's
 * own 1-8 sequence.
 */
export function formatToothRanges(fdiNumbers: number[]): string {
  const sorted = Array.from(new Set(fdiNumbers)).sort((a, b) => a - b);
  if (sorted.length === 0) return "—";

  const parts: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];

  const flush = (end: number) => parts.push(start === end ? `${start}` : `${start}-${end}`);

  for (let i = 1; i < sorted.length; i++) {
    const n = sorted[i];
    if (n === prev + 1) {
      prev = n;
      continue;
    }
    flush(prev);
    start = n;
    prev = n;
  }
  flush(prev);

  return parts.join(", ");
}

/**
 * Groups one visit's flat line items by display label *and* jaw/arch — the
 * same procedure charted on both upper and lower teeth (e.g. a full-mouth
 * Zirconium Crown case) becomes two rows, "Upper - Zirconium Crown" and
 * "Lower - Zirconium Crown", each only ever listing that one arch's teeth.
 * Splitting by arch keeps `teethLabel` short even for a full-mouth
 * restoration (at most 16 teeth per row instead of 32), which is what
 * actually fixes the "one row lists 26 teeth" density problem — collapsing
 * by label alone was too aggressive.
 *
 * The arch prefix lives directly in `label` (not a separate field) since
 * every caller (the PDF and the web Treatment Schedule) already renders
 * `row.label` verbatim — no consumer needs to change to pick it up.
 *
 * Rows come back sorted by total value, descending — a premium treatment
 * plan leads with its headline procedures, not whatever order teeth
 * happened to be charted in.
 */
export function groupProcedureLineItems(items: ProcedureLineItem[], t?: PdfTranslator): GroupedProcedureRow[] {
  const groups = new Map<
    string,
    {
      label: string;
      archLabel: string;
      procedureDisplayLabel: string;
      procedureType: ProcedureType;
      fdiNumbers: number[];
      quantity: number;
      totalMinor: number;
    }
  >();

  for (const item of items) {
    const archLabel = archTitle(item.fdiNumber, t);
    const procedureDisplayLabel = displayLabel(item, t);
    const label = `${archLabel} - ${procedureDisplayLabel}`;
    const total = lineTotalMinor(item);
    const existing = groups.get(label);

    if (existing) {
      existing.fdiNumbers.push(item.fdiNumber);
      existing.quantity += item.quantity;
      existing.totalMinor += total;
    } else {
      groups.set(label, {
        label,
        archLabel,
        procedureDisplayLabel,
        procedureType: item.procedureType,
        fdiNumbers: [item.fdiNumber],
        quantity: item.quantity,
        totalMinor: total,
      });
    }
  }

  return Array.from(groups.values())
    .map((group) => {
      const fdiNumbers = [...group.fdiNumbers].sort((a, b) => a - b);
      return { key: group.label, teethLabel: formatToothRanges(fdiNumbers), ...group, fdiNumbers };
    })
    .sort((a, b) => b.totalMinor - a.totalMinor);
}

/** Display label for each baseline finding on the Clinical Assessment page's
 * conditions table. `HEALTHY` is deliberately absent — it means "nothing
 * charted," never a finding worth a row. */
const CONDITION_LABELS: Partial<Record<ToothCondition, string>> = {
  MISSING: "Missing Tooth",
  DECAYED: "Decayed (Caries)",
  FRACTURED: "Fractured",
  IMPACTED: "Impacted",
  EXISTING_IMPLANT: "Existing Implant",
  EXISTING_CROWN: "Existing Crown",
  EXISTING_BRIDGE: "Existing Bridge",
  ROOT_CANAL_TREATED: "Root Canal (Existing)",
  PERIODONTAL_DISEASE: "Periodontal Disease",
};

export interface GroupedConditionRow {
  /** The condition itself — unique per row, safe as a React list key. */
  key: string;
  label: string;
  /** Every tooth charted with this finding, ascending, deduped. */
  fdiNumbers: number[];
  /** `fdiNumbers` formatted as compact ranges, e.g. "14, 18, 25-28". */
  teethLabel: string;
  quantity: number;
}

/**
 * Groups a plan's baseline findings (`PlanTooth.conditions`) for the
 * Clinical Assessment page's Pre-Treatment Conditions table — one row per
 * distinct condition, every tooth charted with it folded into a formatted
 * range string. A tooth can carry several simultaneous findings at once
 * (this schema's own domain rule — see CLAUDE.md), so the same tooth can
 * legitimately appear in more than one row here; that's a feature, not a
 * double-count bug, since each row describes a different finding. Rows come
 * back sorted by how many teeth are affected, most-prevalent finding first.
 */
export function groupConditions(teeth: PlanTooth[], t?: PdfTranslator): GroupedConditionRow[] {
  const byCondition = new Map<ToothCondition, number[]>();

  for (const tooth of teeth) {
    for (const condition of tooth.conditions) {
      if (condition === "HEALTHY") continue;
      const existing = byCondition.get(condition);
      if (existing) existing.push(tooth.fdiNumber);
      else byCondition.set(condition, [tooth.fdiNumber]);
    }
  }

  return Array.from(byCondition.entries())
    .map(([condition, fdiNumbers]) => {
      const sorted = [...fdiNumbers].sort((a, b) => a - b);
      return {
        key: condition,
        label: t ? t(`conditionLabels.${condition}`) : (CONDITION_LABELS[condition] ?? condition),
        fdiNumbers: sorted,
        teethLabel: formatToothRanges(sorted),
        quantity: sorted.length,
      };
    })
    .sort((a, b) => b.quantity - a.quantity);
}
