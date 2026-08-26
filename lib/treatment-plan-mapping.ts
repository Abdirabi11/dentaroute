/**
 * Reverses `saveTreatmentPlan`'s forward mapping (app/actions/treatments.ts)
 * — Prisma's normalized rows back into the frontend's own request/state
 * shape. Shared by two consumers that both need exactly this: the Zustand
 * `loadTreatmentPlan` action (resume-editing) and the per-plan PDF route
 * (`app/api/offer/pdf/[id]/route.tsx`). Pure data transformation, no I/O —
 * safe to import from both client and server code.
 */
import type { Currency, PatientDetails, PlanTooth, Visit } from "@/lib/types";
import type { TreatmentPlanDetail } from "@/app/actions/treatments";

export interface OfferPlanData {
  patient: PatientDetails;
  currency: Currency;
  headlineDiscountPercent: number;
  visits: Visit[];
  teeth: PlanTooth[];
  /** SAAS-07: ISO string, `undefined` for a plan saved before this feature
   * existed — matches `offerRequestSchema`'s own `validUntil: z.string()
   * .optional()` shape (lib/validation/offer-schema.ts), since this is the
   * exact value `app/api/offer/pdf/[id]/route.tsx` forwards into
   * `<OfferDocument>`. Not consumed by the Zustand resume-editing flow
   * (`loadTreatmentPlan` in lib/store/offer-store.ts) — every save always
   * creates a brand-new plan with its own fresh 30-day clock regardless of
   * what an old one had, so there's nothing for the builder UI to resume
   * or edit here. */
  validUntil?: string;
}

/**
 * Two losses from the forward mapping can't be recovered here:
 *  - `PlanTooth.conditions` comes back as a single-element array — the
 *    original could hold several simultaneous findings before saving
 *    collapsed it to Prisma's single `condition` column.
 *  - `patient.age`/`gender`/`countryOfResidence` are gone — `Patient` has no
 *    columns for them.
 * `headlineDiscountPercent` is back-derived from the saved minor-unit
 * amounts (Prisma only stores the resolved discount, not the original
 * percentage) — exact except where the forward rounding already lost a
 * fraction of a percent.
 */
export function mapTreatmentPlanToOfferData(plan: NonNullable<TreatmentPlanDetail>): OfferPlanData {
  const headlineDiscountPercent =
    plan.subtotalMinor > 0 ? Math.round((plan.headlineDiscountMinor / plan.subtotalMinor) * 100) : 0;

  return {
    patient: {
      firstName: plan.patient.firstName,
      lastName: plan.patient.lastName,
      email: plan.patient.email ?? undefined,
      phone: plan.patient.phone ?? undefined,
      caseId: plan.patient.caseId ?? undefined,
    },
    currency: plan.currency,
    headlineDiscountPercent,
    validUntil: plan.validUntil ? plan.validUntil.toISOString() : undefined,
    visits: [...plan.visits]
      .sort((a, b) => a.visitNumber - b.visitNumber)
      .map((visit) => ({
        visitNumber: visit.visitNumber,
        label: visit.label,
        scheduledDate: visit.scheduledDate ? visit.scheduledDate.toISOString() : undefined,
      })),
    teeth: plan.planTeeth.map((tooth) => ({
      fdiNumber: tooth.fdiNumber,
      conditions: [tooth.condition],
      notes: tooth.notes ?? undefined,
      procedures: tooth.procedures.map((procedure) => ({
        id: procedure.id,
        procedureType: procedure.procedureType,
        description: procedure.description ?? undefined,
        // `catalogItemId` (lib/types.ts) has no Prisma column yet (see
        // `saveTreatmentPlan` in app/actions/treatments.ts) — comes back
        // undefined here, same as any other never-persisted field.
        unitPriceMinor: procedure.unitPriceMinor,
        quantity: procedure.quantity,
        visitNumber: procedure.treatmentVisit.visitNumber,
      })),
    })),
  };
}
