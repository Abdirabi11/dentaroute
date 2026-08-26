import { z } from "zod";

export const patientFormSchema = z.object({
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  email: z.email("Enter a valid email").optional().or(z.literal("")),
  phone: z.string().optional(),
  caseId: z.string().optional(),
  age: z.coerce.number().int().min(0).max(120).optional(),
  gender: z.enum(["MALE", "FEMALE", "OTHER", "UNDISCLOSED"]).optional(),
  countryOfResidence: z.string().optional(),
});

export type PatientFormInput = z.input<typeof patientFormSchema>;
export type PatientFormValues = z.output<typeof patientFormSchema>;

export const procedureFormSchema = z.object({
  procedureType: z.enum([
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
  ]),
  description: z.string().optional(),
  unitPrice: z.coerce.number().nonnegative("Price must be zero or more"),
  quantity: z.coerce.number().int().positive("Quantity must be at least 1"),
  visitNumber: z.coerce.number().int().positive(),
});

export type ProcedureFormInput = z.input<typeof procedureFormSchema>;
export type ProcedureFormValues = z.output<typeof procedureFormSchema>;
