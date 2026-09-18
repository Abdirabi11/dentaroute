import { z } from "zod";

/* -------------------------------------------------------------------------
 * Task 3.2c — Patient merge/revert. Its own file (not folded into
 * lib/validation/crm.ts) — same reasoning lib/validation/media-schema.ts
 * already gave for keeping a sensitive, self-contained domain isolated and
 * easy to review on its own; "the most dangerous transaction in the CRM"
 * doubly qualifies.
 * ---------------------------------------------------------------------- */

// Exactly `updatePatientSchema`'s own field list (lib/validation/crm.ts) —
// the merge review UI (Task 3.2d) can reuse the same fields/labels as the
// Record tab (Task 3.1d) it already parallels. `phone` stands in for
// `phone`/`phoneRaw`/`phoneE164`/`phoneInvalid` together, moved as one
// atomic unit when chosen — see lib/services/duplicates.ts's own note.
const fieldChoice = z.enum(["survivor", "merged"]);

export const patientFieldChoicesSchema = z.object({
  firstName: fieldChoice.optional(),
  lastName: fieldChoice.optional(),
  email: fieldChoice.optional(),
  phone: fieldChoice.optional(),
  passportNo: fieldChoice.optional(),
  birthDate: fieldChoice.optional(),
  nativeLang: fieldChoice.optional(),
  contactLang: fieldChoice.optional(),
  addressLine: fieldChoice.optional(),
  zipCode: fieldChoice.optional(),
  city: fieldChoice.optional(),
  countryCode: fieldChoice.optional(),
  weightKg: fieldChoice.optional(),
  heightCm: fieldChoice.optional(),
});

export type PatientFieldChoices = z.infer<typeof patientFieldChoicesSchema>;

export const mergePatientsSchema = z
  .object({
    survivorId: z.string().min(1),
    mergedId: z.string().min(1),
    fieldChoices: patientFieldChoicesSchema.default({}),
  })
  .refine((value) => value.survivorId !== value.mergedId, {
    message: "Survivor and merged patient must be different",
    path: ["mergedId"],
  });

export type MergePatientsInput = z.infer<typeof mergePatientsSchema>;

export const revertMergeSchema = z.object({ mergeId: z.string().min(1) });
