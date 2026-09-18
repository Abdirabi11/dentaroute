"use server";

import { z } from "zod";
import type { Patient } from "@prisma/client";
import { requireSessionUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { updatePatientSchema } from "@/lib/validation/crm";
import { getPatientById as getPatientByIdService, updatePatient as updatePatientService } from "@/lib/services/patients";

/* -------------------------------------------------------------------------
 * Phase 3 Task 3.1b — Patient Server Actions. `requireSessionUser`, not
 * `requireAdminUser` — patient records are clinic-wide CRM data, visible to
 * every agent the same way Leads/Operations already are; only Reports,
 * Team, and Data Import are the ADMIN-only exceptions in this app.
 * ---------------------------------------------------------------------- */

/** ISO-string DTO — this codebase never returns a raw `Date` from a Server
 * Action. Exposes the full row (this task is the base service; a later
 * task's detail tabs can narrow what's actually rendered). */
export interface PatientDto {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  caseId: string | null;
  dateOfBirth: string | null;
  age: number | null;
  gender: string | null;
  countryOfResidence: string | null;
  phoneRaw: string;
  phoneE164: string | null;
  phoneInvalid: boolean;
  passportNo: string | null;
  birthDate: string | null;
  nativeLang: string | null;
  contactLang: string | null;
  addressLine: string | null;
  zipCode: string | null;
  city: string | null;
  countryCode: string | null;
  weightKg: number | null;
  heightCm: number | null;
  completeness: number;
  importedFrom: string | null;
  importedAt: string | null;
  externalId: string | null;
  mergedIntoId: string | null;
  mergedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function toPatientDto(patient: Patient): PatientDto {
  return {
    id: patient.id,
    firstName: patient.firstName,
    lastName: patient.lastName,
    email: patient.email,
    phone: patient.phone,
    caseId: patient.caseId,
    dateOfBirth: patient.dateOfBirth ? patient.dateOfBirth.toISOString() : null,
    age: patient.age,
    gender: patient.gender,
    countryOfResidence: patient.countryOfResidence,
    phoneRaw: patient.phoneRaw,
    phoneE164: patient.phoneE164,
    phoneInvalid: patient.phoneInvalid,
    passportNo: patient.passportNo,
    birthDate: patient.birthDate ? patient.birthDate.toISOString() : null,
    nativeLang: patient.nativeLang,
    contactLang: patient.contactLang,
    addressLine: patient.addressLine,
    zipCode: patient.zipCode,
    city: patient.city,
    countryCode: patient.countryCode,
    weightKg: patient.weightKg,
    heightCm: patient.heightCm,
    completeness: patient.completeness,
    importedFrom: patient.importedFrom,
    importedAt: patient.importedAt ? patient.importedAt.toISOString() : null,
    externalId: patient.externalId,
    mergedIntoId: patient.mergedIntoId,
    mergedAt: patient.mergedAt ? patient.mergedAt.toISOString() : null,
    createdAt: patient.createdAt.toISOString(),
    updatedAt: patient.updatedAt.toISOString(),
  };
}

const getPatientByIdSchema = z.object({ patientId: z.string().min(1) });

/** Ownership (does this id belong to my clinic) and the `VIEWED` audit
 * write both happen inside `getPatientById` (lib/services/patients.ts) —
 * this action's only job is auth + input shape. */
export const getPatientById = createSafeAction(getPatientByIdSchema, requireSessionUser, async ({ patientId }, user) => {
  const patient = await getPatientByIdService(user.clinicId, patientId, user.id);
  if (!patient) throw new Error("Patient not found");
  return toPatientDto(patient);
});

const updatePatientActionSchema = updatePatientSchema.extend({ patientId: z.string().min(1) });

export const updatePatient = createSafeAction(updatePatientActionSchema, requireSessionUser, async (parsed, user) => {
  const { patientId, ...input } = parsed;
  const patient = await updatePatientService(user.clinicId, user.id, patientId, input);
  return toPatientDto(patient);
});
