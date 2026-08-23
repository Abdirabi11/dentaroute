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

const procedureSchema = z.object({
  id: z.string(),
  procedureType: z.enum(PROCEDURE_TYPES),
  description: z.string().optional(),
  unitPriceMinor: z.number().int().nonnegative(),
  quantity: z.number().int().positive(),
  visitNumber: z.number().int().positive(),
});

const planToothSchema = z.object({
  fdiNumber: z.number().int().refine(isValidFdiNumber, {
    message: "Tooth number must be valid FDI notation (11-18, 21-28, 31-38, 41-48)",
  }),
  condition: z.enum(TOOTH_CONDITIONS),
  notes: z.string().optional(),
  procedures: z.array(procedureSchema),
});

const visitSchema = z.object({
  visitNumber: z.number().int().positive(),
  label: z.string().min(1),
  scheduledDate: z.string().optional(),
});

export const offerRequestSchema = z.object({
  clinicName: z.string().min(1),
  patient: z.object({
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    email: z.email().optional().or(z.literal("")),
    phone: z.string().optional(),
  }),
  currency: z.enum(["GBP", "USD", "EUR"]),
  headlineDiscountPercent: z.number().min(0).max(100),
  visits: z.array(visitSchema).min(1),
  teeth: z.array(planToothSchema),
  validUntil: z.string().optional(),
});

export type OfferRequest = z.infer<typeof offerRequestSchema>;
