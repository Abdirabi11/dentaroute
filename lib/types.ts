export type ToothCondition =
  | "HEALTHY"
  | "DECAYED"
  | "MISSING"
  | "FRACTURED"
  | "IMPACTED"
  | "EXISTING_IMPLANT"
  | "EXISTING_CROWN"
  | "EXISTING_BRIDGE"
  | "ROOT_CANAL_TREATED"
  | "PERIODONTAL_DISEASE";

export type ProcedureType =
  | "FILLING"
  | "CROWN"
  | "BRIDGE"
  | "VENEER"
  | "IMPLANT"
  | "ABUTMENT"
  | "ROOT_CANAL"
  | "EXTRACTION"
  | "BONE_GRAFT"
  | "SCALE_AND_POLISH"
  | "WHITENING"
  | "ORTHODONTIC_ALIGNER";

export type Currency = "GBP" | "USD" | "EUR";

export type PlanStatus = "DRAFT" | "SENT" | "ACCEPTED" | "DECLINED" | "EXPIRED";

/** A billable line item, always priced in minor units (e.g. pence, cents). */
export interface Procedure {
  id: string;
  procedureType: ProcedureType;
  description?: string;
  /** Id of the `CatalogItem` this procedure's `description`/`unitPriceMinor`
   * were last auto-filled from (components/offer/ToothEditor.tsx's catalog
   * `<select>`) — lets that dropdown show the current selection instead of
   * resetting to "Custom / Manual Entry" on every render. `undefined` means
   * manual entry, or a catalog item that no longer exists. Not yet backed by
   * a Prisma column, so it survives only for the current session (see
   * `saveTreatmentPlan` in app/actions/treatments.ts). */
  catalogItemId?: string;
  unitPriceMinor: number;
  quantity: number;
  visitNumber: number;
}

/**
 * A single FDI tooth as it exists within a plan: the observed condition(s),
 * plus an array of billable procedures. Never merge the two. A tooth can
 * carry multiple simultaneous findings (e.g. both Decayed and Fractured) —
 * `conditions` is never empty; "nothing charted" is represented as `["HEALTHY"]`.
 */
export interface PlanTooth {
  fdiNumber: number;
  conditions: ToothCondition[];
  notes?: string;
  procedures: Procedure[];
}

export interface Visit {
  visitNumber: number;
  label: string;
  scheduledDate?: string;
}

export type Gender = "MALE" | "FEMALE" | "OTHER" | "UNDISCLOSED";

export interface PatientDetails {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  /** Clinic-assigned case reference, shown on the proposal for their records. */
  caseId?: string;
  age?: number;
  gender?: Gender;
  countryOfResidence?: string;
}

export interface PricingBreakdown {
  currency: Currency;
  subtotalMinor: number;
  headlineDiscountMinor: number;
  effectiveDiscountMinor: number;
  totalMinor: number;
}

export type PatientMediaKind = "XRAY" | "PHOTO";

/**
 * An uploaded patient record image (X-ray, CBCT, intraoral photo). Stored
 * as a base64 data URI — there's no blob storage layer yet, so the image
 * travels with the plan state itself and through to the PDF export API.
 */
export interface PatientMediaItem {
  id: string;
  kind: PatientMediaKind;
  caption?: string;
  dataUrl: string;
}
