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
  unitPriceMinor: number;
  quantity: number;
  visitNumber: number;
}

/**
 * A single FDI tooth as it exists within a plan: one observed condition,
 * plus an array of billable procedures. Never merge the two.
 */
export interface PlanTooth {
  fdiNumber: number;
  condition: ToothCondition;
  notes?: string;
  procedures: Procedure[];
}

export interface Visit {
  visitNumber: number;
  label: string;
  scheduledDate?: string;
}

export interface PatientDetails {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
}

export interface PricingBreakdown {
  currency: Currency;
  subtotalMinor: number;
  headlineDiscountMinor: number;
  effectiveDiscountMinor: number;
  totalMinor: number;
}
