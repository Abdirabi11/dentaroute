import type { MedicalQuestion } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  listPatientTreatmentPlans,
  listPatientMedicalAnswers,
  type PatientTreatmentPlanRow,
  type PatientMedicalAnswerRow,
} from "@/lib/services/patients";
import { getActiveMedicalQuestions } from "@/lib/services/definitions";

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
  /** The clinic's own configured questionnaire (Definitions > Medical
   * Questions), active questions only — what `PortalMedicalForm` renders
   * when `answers` is still empty. */
  medicalQuestions: MedicalQuestion[];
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

  const [treatmentPlans, answers, medicalQuestions] = await Promise.all([
    listPatientTreatmentPlans(patient.clinicId, patient.id),
    listPatientMedicalAnswers(patient.clinicId, patient.id),
    getActiveMedicalQuestions(patient.clinicId),
  ]);

  return { id: patient.id, firstName: patient.firstName, lastName: patient.lastName, treatmentPlans, answers, medicalQuestions };
}

export type PortalOfferStatus = "ACCEPTED" | "DECLINED";

export interface UpdatePortalOfferStatusResult {
  planId: string;
  status: PortalOfferStatus;
}

/**
 * Task 4.4, Step 2 — the patient's own self-service response to an offer.
 * Only ever transitions a plan that is currently `SENT` — accepting or
 * declining an already-decided (or not-yet-sent) plan through this path is
 * refused server-side, not just hidden in `PortalOfferList`'s own button
 * visibility: this is a public, tokenless endpoint any client could call
 * directly with an arbitrary `planId`/`status`, so the state-machine check
 * has to live here, not only in the UI that happens to call it correctly.
 *
 * Deliberately reimplements this one `TreatmentPlan.status` write directly
 * rather than importing anything from app/actions/treatments.ts — that
 * file is the Offer Builder's own save/pricing pipeline (this task's own
 * CRITICAL GUARDRAIL keeps it and `app/[locale]/(protected)/create/**`
 * off limits), and this portal action's need — flip one plan's status,
 * after verifying it belongs to this patient — is narrower than anything
 * that pipeline exposes anyway.
 */
export async function updatePortalOfferStatus(
  patientId: string,
  planId: string,
  status: PortalOfferStatus,
): Promise<UpdatePortalOfferStatusResult> {
  return prisma.$transaction(async (tx) => {
    // A soft-deleted patient's own portal page already 404s before ever
    // rendering an Accept/Decline button (`getPortalPatientView`'s own
    // `deletedAt` check) — this re-checks it here too, since a still-valid
    // `PortalToken` for a patient soft-deleted *after* the link was sent
    // must not let this action through just because the UI that would
    // normally block it was never reached.
    const patient = await tx.patient.findUnique({ where: { id: patientId }, select: { deletedAt: true } });
    if (!patient || patient.deletedAt) throw new Error("Patient not found");

    const plan = await tx.treatmentPlan.findUnique({
      where: { id: planId },
      select: { id: true, patientId: true, clinicId: true, title: true, status: true, deletedAt: true },
    });
    if (!plan || plan.patientId !== patientId || plan.deletedAt) {
      throw new Error("Treatment plan not found");
    }
    if (plan.status !== "SENT") {
      throw new Error("This offer is no longer awaiting a decision");
    }

    await tx.treatmentPlan.update({ where: { id: planId }, data: { status } });

    // Best-effort: log this on the patient's most recently created linked
    // Lead, if one exists. `Activity.leadId` is a required foreign key
    // (unlike `Patient.leads`, which can legitimately be empty for a
    // patient who was never converted from a Lead), so a patient with no
    // linked Lead at all simply has nothing for this event to attach to —
    // the plan's own status change above still happens regardless.
    const lead = await tx.lead.findFirst({
      where: { clinicId: plan.clinicId, patientId },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });

    if (lead) {
      await tx.lead.update({
        where: { id: lead.id },
        data: { lastActivityAt: new Date(), touchCount: { increment: 1 } },
      });
      await tx.activity.create({
        data: {
          clinicId: plan.clinicId,
          leadId: lead.id,
          // No CRM `User` acted here — a patient did, through the portal.
          // `Activity.userId` carries no foreign key (unlike `leadId`
          // above), so this sentinel is safe: every real actor id is a
          // cuid, never the literal string "portal".
          userId: "portal",
          type: status === "ACCEPTED" ? "OFFER_ACCEPTED" : "OFFER_DECLINED",
          body: `Patient ${status === "ACCEPTED" ? "accepted" : "declined"} the offer "${plan.title}" via the patient portal.`,
          meta: { planId: plan.id, planTitle: plan.title },
        },
      });
    }

    return { planId: plan.id, status };
  });
}
