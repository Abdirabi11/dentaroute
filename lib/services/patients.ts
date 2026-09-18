import type { Patient } from "@prisma/client";
import { prisma } from "@/lib/db";
import { parsePhone } from "@/lib/phone";
import type { UpdatePatientInput } from "@/lib/validation/crm";

/* -------------------------------------------------------------------------
 * Phase 3 Task 3.1b — Patient module base service. `listPatients`,
 * `listPatientEnquiries`, and the media presign functions plan-phase3.md
 * §3.1 also lists are out of scope here — this task is schema + the
 * completeness score + the two reads/writes every later Patient task
 * builds on (`getPatientById`, `updatePatient`).
 * ---------------------------------------------------------------------- */

/** Just the fields the score actually reads — callers pass either a full
 * `Patient` row or, from `updatePatient`, a merged existing+incoming view
 * before the row is actually written, so the new completeness is computed
 * from the same data the write is about to persist rather than a stale
 * pre-update snapshot. */
export interface CompletenessInput {
  firstName: string;
  lastName: string;
  phoneE164: string | null;
  phoneInvalid: boolean;
  birthDate: Date | null;
  countryCode: string | null;
  email: string | null;
  passportNo: string | null;
}

/** Mirrors plan-phase3.md §3.1's weighting table exactly — total 100. */
const COMPLETENESS_WEIGHTS = {
  fullName: 20,
  phone: 20,
  birthDate: 15,
  countryCode: 10,
  email: 10,
  passportNo: 10,
  medicalAnswers: 15,
} as const;

/**
 * Scores a patient's record completeness 0-100. `hasMedicalAnswers` is
 * passed in rather than derived here (e.g. from `patient.answers.length`)
 * so this stays a pure function — the caller decides how fresh that count
 * needs to be, and a Levenshtein-style in-memory pass over every patient
 * for a list view never needs a per-row `MedicalAnswer` query just to
 * satisfy this signature.
 *
 * `fullName` isn't a real column (`Patient` has `firstName`/`lastName`,
 * not a combined field) — scored as "both names present" instead, the
 * same derivation `lib/services/import/importer.ts`'s `fullNameFrom`
 * already uses for display purposes elsewhere in this app.
 */
export function calculateCompleteness(patient: CompletenessInput, hasMedicalAnswers: boolean): number {
  let score = 0;

  if (`${patient.firstName} ${patient.lastName}`.trim()) score += COMPLETENESS_WEIGHTS.fullName;
  // "must be valid/present" — an unparsable phone number is still saved
  // (see `Lead.phoneInvalid`'s own precedent), just never credited here.
  if (patient.phoneE164?.trim() && !patient.phoneInvalid) score += COMPLETENESS_WEIGHTS.phone;
  if (patient.birthDate) score += COMPLETENESS_WEIGHTS.birthDate;
  if (patient.countryCode?.trim()) score += COMPLETENESS_WEIGHTS.countryCode;
  if (patient.email?.trim()) score += COMPLETENESS_WEIGHTS.email;
  if (patient.passportNo?.trim()) score += COMPLETENESS_WEIGHTS.passportNo;
  if (hasMedicalAnswers) score += COMPLETENESS_WEIGHTS.medicalAnswers;

  return score;
}

/**
 * Fetches a patient and writes a `VIEWED` `AuditLog` entry — plan-
 * phase3.md §3.1's acceptance criterion "opening a patient record writes
 * an audit entry naming the viewer." Returns `null` for a wrong-clinic or
 * soft-deleted id (same not-found convention `getOperationById` already
 * established) rather than throwing, and deliberately writes no audit
 * entry in that case — nothing was actually viewed.
 */
export async function getPatientById(clinicId: string, patientId: string, actorId: string): Promise<Patient | null> {
  const patient = await prisma.patient.findUnique({ where: { id: patientId } });
  if (!patient || patient.clinicId !== clinicId || patient.deletedAt) return null;

  await prisma.auditLog.create({
    data: { userId: actorId, clinicId, action: "VIEWED", entityType: "Patient", entityId: patientId },
  });

  return patient;
}

/**
 * Updates a patient's record and recomputes `completeness` in the same
 * write — every field here is independently optional, and a key `input`
 * doesn't carry is left untouched on the row, not cleared (see
 * `updatePatientSchema`'s own note on why this schema has no "clear a
 * field back to null" path yet). Completeness is scored against the
 * *merged* view (existing row + whatever this call is changing), so it
 * reflects the row this write is about to produce, not the one before it.
 */
export async function updatePatient(
  clinicId: string,
  actorId: string,
  patientId: string,
  input: UpdatePatientInput,
): Promise<Patient> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.patient.findUnique({ where: { id: patientId } });
    if (!existing || existing.clinicId !== clinicId || existing.deletedAt) throw new Error("Patient not found");

    const parsedPhone = input.phone ? parsePhone(input.phone) : null;
    const nextEmail = input.email || undefined;

    const merged: CompletenessInput = {
      firstName: input.firstName ?? existing.firstName,
      lastName: input.lastName ?? existing.lastName,
      email: nextEmail ?? existing.email,
      phoneE164: input.phone ? parsedPhone?.e164 ?? null : existing.phoneE164,
      phoneInvalid: input.phone ? (parsedPhone ? !parsedPhone.valid : true) : existing.phoneInvalid,
      birthDate: input.birthDate ?? existing.birthDate,
      countryCode: input.countryCode ?? existing.countryCode,
      passportNo: input.passportNo ?? existing.passportNo,
    };

    const hasMedicalAnswers = (await tx.medicalAnswer.count({ where: { patientId } })) > 0;

    const updated = await tx.patient.update({
      where: { id: patientId },
      data: {
        firstName: input.firstName,
        lastName: input.lastName,
        email: nextEmail,
        passportNo: input.passportNo,
        birthDate: input.birthDate,
        nativeLang: input.nativeLang,
        contactLang: input.contactLang,
        addressLine: input.addressLine,
        zipCode: input.zipCode,
        city: input.city,
        countryCode: input.countryCode,
        weightKg: input.weightKg,
        heightCm: input.heightCm,
        ...(input.phone
          ? {
              phone: input.phone,
              phoneRaw: input.phone,
              phoneE164: parsedPhone?.e164 ?? undefined,
              phoneInvalid: parsedPhone ? !parsedPhone.valid : true,
            }
          : {}),
        completeness: calculateCompleteness(merged, hasMedicalAnswers),
      },
    });

    await tx.auditLog.create({
      data: {
        userId: actorId,
        clinicId,
        action: "UPDATED",
        entityType: "Patient",
        entityId: patientId,
        details: { fields: Object.keys(input) },
      },
    });

    return updated;
  });
}
