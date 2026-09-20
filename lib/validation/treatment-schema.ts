import { z } from "zod";
import { patientDetailsSchema, planToothSchema, visitSchema } from "@/lib/validation/offer-schema";

/** Reuses `offer-schema.ts`'s primitives directly (not a re-declared copy)
 * so the shape a saved plan is validated against and the shape the PDF
 * export route already validates can never quietly drift apart — the same
 * `procedureSchema`, `planToothSchema`, `visitSchema`, `patientDetailsSchema`
 * back both. */
export const saveTreatmentPlanSchema = z.object({
  patient: patientDetailsSchema,
  currency: z.enum(["GBP", "USD", "EUR"]),
  headlineDiscountPercent: z.number().min(0).max(100),
  visits: z.array(visitSchema).min(1),
  teeth: z.array(planToothSchema),
  // The PDF's language, chosen per offer for the patient (not the agent's
  // own UI language — see lib/pdf/resolve-locale.ts's `PDF_LOCALES`).
  // Lowercase here (matching that same list) — `saveTreatmentPlan`
  // (app/actions/treatments.ts) upper-cases it for Prisma's `Locale` enum,
  // and `mapTreatmentPlanToOfferData` lower-cases it back on the way out —
  // the one boundary where this app's usual "enums are uppercase, locale
  // tags are lowercase" conventions meet.
  pdfLocale: z.enum(["en", "tr", "ar"]).default("en"),
  // Selected Doctor/Hospital/BankAccount definitions — plain ids from the
  // Zustand store, ownership-checked against the caller's clinic inside
  // `saveTreatmentPlan`'s transaction before being `connect`ed.
  doctorId: z.string().nullable().optional(),
  hospitalId: z.string().nullable().optional(),
  bankAccountId: z.string().nullable().optional(),
  // Agent Speed & Performance Metrics — the originating Lead's id, read
  // straight off the `?leadId=` the Offer Builder was opened with
  // (components/offer/OfferHeaderBanner.tsx), so `saveTreatmentPlan` can
  // stamp that Lead's `planAssignedAt`. Optional: most saves have no
  // originating lead (a walk-in patient, or a lead created before this
  // feature existed), and ownership against the caller's clinic is
  // re-checked server-side regardless of what's sent here.
  leadId: z.string().optional(),
});

/** The same 4 values `EDITABLE_STATUSES` (app/actions/treatments.ts) always
 * allowed — EXPIRED is deliberately excluded, since nothing in the UI
 * should ever set it directly; only the expire-offers cron does. */
export const EDITABLE_STATUS_VALUES = ["DRAFT", "SENT", "ACCEPTED", "DECLINED"] as const;

export const updateTreatmentStatusSchema = z.object({
  id: z.string().min(1),
  newStatus: z.enum(EDITABLE_STATUS_VALUES),
});

export const deleteTreatmentPlanSchema = z.object({
  id: z.string().min(1),
});
