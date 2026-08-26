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
