import { z } from "zod";
import { isValidFdiNumber } from "@/lib/fdi/constants";

const TOOTH_CONDITIONS = [
  "HEALTHY",
  "DECAYED",
  "MISSING",
  "FRACTURED",
  "IMPACTED",
  "EXISTING_IMPLANT",
  "EXISTING_CROWN",
  "EXISTING_BRIDGE",
  "ROOT_CANAL_TREATED",
  "PERIODONTAL_DISEASE",
] as const;

const PROCEDURE_TYPES = [
  "FILLING",
  "CROWN",
  "BRIDGE",
  "VENEER",
  "IMPLANT",
  "ABUTMENT",
  "ROOT_CANAL",
  "EXTRACTION",
  "BONE_GRAFT",
  "SCALE_AND_POLISH",
  "WHITENING",
  "ORTHODONTIC_ALIGNER",
] as const;

// Exported (not just used internally) so app/actions/treatments.ts's
// `saveTreatmentPlan` — the Server Action that actually persists a plan —
// can validate against the exact same shapes the PDF-export route already
// does, via lib/validation/treatment-schema.ts. One definition, never two
// schemas silently drifting apart.
export const procedureSchema = z.object({
  id: z.string(),
  procedureType: z.enum(PROCEDURE_TYPES),
  description: z.string().optional(),
  catalogItemId: z.string().optional(),
  unitPriceMinor: z.number().int().nonnegative(),
  quantity: z.number().int().positive(),
  visitNumber: z.number().int().positive(),
});

export const planToothSchema = z.object({
  fdiNumber: z.number().int().refine(isValidFdiNumber, {
    message: "Tooth number must be valid FDI notation (11-18, 21-28, 31-38, 41-48)",
  }),
  conditions: z.array(z.enum(TOOTH_CONDITIONS)).min(1),
  notes: z.string().optional(),
  procedures: z.array(procedureSchema),
});

export const visitSchema = z.object({
  visitNumber: z.number().int().positive(),
  label: z.string().min(1),
  scheduledDate: z.string().optional(),
});

// Same reasoning as the exports above: `saveTreatmentPlan` validates
// against this exact shape too, via treatment-schema.ts. The lenient
// `firstName`/`lastName`/`email` rules below are deliberate — see the
// comments where they're used in `offerRequestSchema`.
export const patientDetailsSchema = z.object({
  firstName: z.string(),
  lastName: z.string(),
  email: z.string().optional(),
  phone: z.string().optional(),
  caseId: z.string().optional(),
  age: z.number().int().min(0).max(120).optional(),
  gender: z.enum(["MALE", "FEMALE", "OTHER", "UNDISCLOSED"]).optional(),
  countryOfResidence: z.string().optional(),
});

// Passed straight to @react-pdf/renderer's <Image src={...}> server-side,
// which will fetch an arbitrary URL string — restricting this to genuine
// base64 data URIs closes an SSRF path a crafted `dataUrl` would otherwise
// open (e.g. a client sending an internal-network URL instead of an image).
const mediaSchema = z.object({
  id: z.string(),
  kind: z.enum(["XRAY", "PHOTO"]),
  caption: z.string().optional(),
  dataUrl: z.string().regex(/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+=*$/, {
    message: "Image must be a base64-encoded data URI",
  }),
});

export const offerRequestSchema = z.object({
  clinicName: z.string().min(1),
  agentName: z.string().optional().default("Medical Coordinator"),
  doctorName: z.string().optional().default(""),
  // Not `.min(1)` on `firstName`/`lastName`, not `z.email()` on `email` —
  // a treatment plan can be built and saved before the patient's name is
  // filled in (`saveTreatmentPlan` already defaults to "Unknown"/"Patient"),
  // and `saveTreatmentPlan` never validated email format either, so a plan
  // resumed via `loadTreatmentPlan`/`getTreatmentPlanById` can carry an
  // already-persisted, not-quite-valid-format email. Enforcing either rule
  // only here, stricter than the path that wrote the data in the first
  // place, is exactly what caused this export's 400 the first time this
  // schema was written — see `patientDetailsSchema`, above, for the shape.
  patient: patientDetailsSchema,
  currency: z.enum(["GBP", "USD", "EUR"]),
  headlineDiscountPercent: z.number().min(0).max(100),
  visits: z.array(visitSchema).min(1),
  teeth: z.array(planToothSchema),
  media: z.array(mediaSchema).default([]),
  validUntil: z.string().optional(),
  // Plain ids from the Zustand store's own `doctorId`/`hospitalId`/
  // `bankAccountId` fields (never `undefined` from that source, only a
  // string or `null`) — `resolveOfferAssignments` (app/actions/treatments.ts)
  // looks each one up server-side, scoped to the caller's clinic, before
  // this ad-hoc export ever touches the full Doctor/Hospital/BankAccount
  // record.
  doctorId: z.string().nullable().optional(),
  hospitalId: z.string().nullable().optional(),
  bankAccountId: z.string().nullable().optional(),
});

export type OfferRequest = z.infer<typeof offerRequestSchema>;
