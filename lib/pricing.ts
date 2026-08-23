/**
 * Pure pricing logic. All monetary values are minor units (integer pence /
 * cents) — never floats — so summation and percentage math never drifts
 * from floating-point rounding error.
 */
import type { PlanTooth, PricingBreakdown, ProcedureType, Currency } from "./types";

/**
 * Lab-sourced procedures (implants, bone grafts) carry a fixed external
 * cost the clinic cannot discount, so promotional percentages never apply
 * to them. This is why "headline" and "effective" discount can diverge.
 */
const DISCOUNT_EXEMPT_PROCEDURES: ReadonlySet<ProcedureType> = new Set([
  "IMPLANT",
  "BONE_GRAFT",
]);

export function lineTotalMinor(procedure: { unitPriceMinor: number; quantity: number }): number {
  return procedure.unitPriceMinor * procedure.quantity;
}

export function subtotalMinor(teeth: PlanTooth[]): number {
  return teeth.reduce(
    (sum, tooth) =>
      sum + tooth.procedures.reduce((toothSum, proc) => toothSum + lineTotalMinor(proc), 0),
    0,
  );
}

/** Sum of line totals for procedures that a headline % discount may apply to. */
function discountablePrincipalMinor(teeth: PlanTooth[]): number {
  return teeth.reduce(
    (sum, tooth) =>
      sum +
      tooth.procedures
        .filter((proc) => !DISCOUNT_EXEMPT_PROCEDURES.has(proc.procedureType))
        .reduce((toothSum, proc) => toothSum + lineTotalMinor(proc), 0),
    0,
  );
}

/**
 * Rounds to the nearest minor unit, half-up. Kept as a single named helper
 * so every percentage calculation rounds identically.
 */
function roundMinor(value: number): number {
  return Math.round(value);
}

export interface PricingInput {
  teeth: PlanTooth[];
  currency: Currency;
  /** The advertised percentage discount, e.g. 20 for "20% off", 0-100. */
  headlineDiscountPercent: number;
}

/**
 * Computes the full pricing breakdown for a treatment plan.
 *
 * - `headlineDiscountMinor` is the discount as advertised to the patient:
 *   the full percentage applied against the entire subtotal.
 * - `effectiveDiscountMinor` is the discount actually realized once
 *   discount-exempt line items (e.g. implants) are excluded.
 */
export function calculatePricing({
  teeth,
  currency,
  headlineDiscountPercent,
}: PricingInput): PricingBreakdown {
  const subtotal = subtotalMinor(teeth);
  const discountablePrincipal = discountablePrincipalMinor(teeth);

  const headlineDiscountMinor = roundMinor((subtotal * headlineDiscountPercent) / 100);
  const effectiveDiscountMinor = roundMinor(
    (discountablePrincipal * headlineDiscountPercent) / 100,
  );

  const totalMinor = subtotal - effectiveDiscountMinor;

  return {
    currency,
    subtotalMinor: subtotal,
    headlineDiscountMinor,
    effectiveDiscountMinor,
    totalMinor,
  };
}

const CURRENCY_LOCALE: Record<Currency, string> = {
  GBP: "en-GB",
  USD: "en-US",
  EUR: "de-DE",
};

/** Formats a minor-unit integer as a localized currency string. */
export function formatMinor(amountMinor: number, currency: Currency): string {
  return new Intl.NumberFormat(CURRENCY_LOCALE[currency], {
    style: "currency",
    currency,
  }).format(amountMinor / 100);
}
