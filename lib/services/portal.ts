import { prisma } from "@/lib/db";
import {
  listPatientTreatmentPlans,
  listPatientMedicalAnswers,
  type PatientTreatmentPlanRow,
  type PatientMedicalAnswerRow,
} from "@/lib/services/patients";

/* -------------------------------------------------------------------------
 * Task 4.3, Step 3 — the patient-facing read behind `/portal/[token]`.
 * Deliberately its own, narrower function rather than `getPatientById`
 * (lib/services/patients.ts): that one is `clinicId`-scoped (nothing to
 * check here — a verified `PortalToken` already *is* the access grant) and
 * writes a staff-facing `VIEWED` AuditLog entry keyed to an agent
 * `actorId`, neither of which makes sense for a patient viewing their own
 * record with no CRM session at all.
 * ---------------------------------------------------------------------- */

export interface PortalPatientView {
  id: string;
  firstName: string;
  lastName: string;
  treatmentPlans: PatientTreatmentPlanRow[];
  answers: PatientMedicalAnswerRow[];
}

/** Returns `null` for a soft-deleted patient — same "already gone"
 * treatment `getPatientById` gives a wrong-clinic id, so an expired-in-
 * spirit patient record behaves the same as an expired token: `notFound()`
 * at the call site, not a page rendered from a record staff can no longer
 * see either. */
export async function getPortalPatientView(patientId: string): Promise<PortalPatientView | null> {
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    select: { id: true, clinicId: true, firstName: true, lastName: true, deletedAt: true },
  });
  if (!patient || patient.deletedAt) return null;

  const [treatmentPlans, answers] = await Promise.all([
    listPatientTreatmentPlans(patient.clinicId, patient.id),
    listPatientMedicalAnswers(patient.clinicId, patient.id),
  ]);

  return { id: patient.id, firstName: patient.firstName, lastName: patient.lastName, treatmentPlans, answers };
}
