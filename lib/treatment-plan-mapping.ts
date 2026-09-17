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
import type { PdfLocale } from "@/lib/pdf/resolve-locale";

export interface OfferPlanData {
  patient: PatientDetails;
  currency: Currency;
  headlineDiscountPercent: number;
  visits: Visit[];
  teeth: PlanTooth[];
  /** The language this plan's PDF renders in, chosen by the agent at save
   * time — lowercased from Prisma's `Locale` enum. `app/api/offer/pdf/
   * [id]/route.tsx` uses this directly as the PDF's locale, not any
   * request-level negotiation, so re-downloading a saved offer always
   * reproduces the language it was created in regardless of the
   * downloading agent's own current UI language. */
  pdfLocale: PdfLocale;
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
  /** Plain FK scalars, always present on `plan` regardless of whether
   * `getTreatmentPlanById`'s `include` also pulled in the full `doctor`/
   * `hospital`/`bankAccount` relation objects (Prisma always returns scalar
   * columns; `include` only adds the relation on top). Feeds the Zustand
   * store's own id-only fields directly — see `loadTreatmentPlan`. */
  doctorId: string | null;
  hospitalId: string | null;
  bankAccountId: string | null;
}

/**
 * One loss from the forward mapping can't be recovered here:
 *  - `PlanTooth.conditions` comes back as a single-element array — the
 *    original could hold several simultaneous findings before saving
 *    collapsed it to Prisma's single `condition` column.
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
      age: plan.patient.age ?? undefined,
      gender: plan.patient.gender ?? undefined,
      countryOfResidence: plan.patient.countryOfResidence ?? undefined,
    },
    currency: plan.currency,
    headlineDiscountPercent,
    pdfLocale: plan.pdfLocale.toLowerCase() as PdfLocale,
    validUntil: plan.validUntil ? plan.validUntil.toISOString() : undefined,
    doctorId: plan.doctorId,
    hospitalId: plan.hospitalId,
    bankAccountId: plan.bankAccountId,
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
