import type { MedicalQuestion } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  listPatientTreatmentPlans,
  listPatientMedicalAnswers,
  type PatientTreatmentPlanRow,
  type PatientMedicalAnswerRow,
} from "@/lib/services/patients";
import { getActiveMedicalQuestions } from "@/lib/services/definitions";
import { updateLeadStage } from "@/lib/services/leads";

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

export type PortalDecisionType = "ACCEPTED" | "DECLINED";

export interface SubmitPlanDecisionInput {
  planId: string;
  decision: PortalDecisionType;
  declineReason?: string;
  ipHash: string;
  userAgent: string | null;
  tokenId: string;
}

export interface SubmitPlanDecisionResult {
  planId: string;
  decision: PortalDecisionType;
}

/**
 * Task 4.4 — the patient's own self-service response to an offer,
 * superseding the earlier Task 4.3 `updatePortalOfferStatus` (a plain
 * status flip with no snapshot/audit trail). Only ever transitions a plan
 * that is currently `SENT` — accepting or declining an already-decided
 * (or not-yet-sent) plan is refused server-side, not just hidden in
 * `PortalOfferList`'s own button visibility: this is a public endpoint
 * `app/actions/portal.ts` exposes, callable directly with an arbitrary
 * `planId`/`decision`, so the state-machine check has to live here.
 *
 * Session/challenge validation is NOT this function's job — that's
 * `app/actions/portal.ts`'s (it alone can read the session cookie); by the
 * time this runs, the caller has already confirmed the token doesn't
 * require a challenge, or that a valid `PortalSession` exists for it.
 *
 * Deliberately reimplements the `TreatmentPlan.status` write directly
 * rather than importing anything from app/actions/treatments.ts — that
 * file is the Offer Builder's own save/pricing pipeline (this task's own
 * CRITICAL GUARDRAIL keeps it and `app/[locale]/(protected)/create/**`
 * off limits), and this portal action's need — flip one plan's status,
 * after verifying it belongs to this patient — is narrower than anything
 * that pipeline exposes anyway. The Lead-to-WON transition on acceptance,
 * by contrast, *does* reuse `updateLeadStage` (lib/services/leads.ts) —
 * that's genuinely the same operation an agent dragging a lead to WON
 * triggers, CAPI event included, and duplicating its own careful
 * first-time-only WON handling here would only risk the two diverging.
 */
export async function submitPlanDecision(patientId: string, input: SubmitPlanDecisionInput): Promise<SubmitPlanDecisionResult> {
  const { planId, decision, declineReason, ipHash, userAgent, tokenId } = input;

  const { clinicId } = await prisma.$transaction(async (tx) => {
    // A soft-deleted patient's own portal page already 404s before ever
    // rendering an Accept/Decline button (`getPortalPatientView`'s own
    // `deletedAt` check) — this re-checks it here too, since a still-valid
    // `PortalToken`/`PortalSession` for a patient soft-deleted *after* the
    // link was sent must not let this action through just because the UI
    // that would normally block it was never reached.
    const patient = await tx.patient.findUnique({ where: { id: patientId }, select: { deletedAt: true } });
    if (!patient || patient.deletedAt) throw new Error("Patient not found");

    const plan = await tx.treatmentPlan.findUnique({
      where: { id: planId },
      select: {
        id: true,
        patientId: true,
        clinicId: true,
        title: true,
        status: true,
        deletedAt: true,
        currency: true,
        totalMinor: true,
        subtotalMinor: true,
        headlineDiscountMinor: true,
        effectiveDiscountMinor: true,
        validUntil: true,
      },
    });
    if (!plan || plan.patientId !== patientId || plan.deletedAt) {
      throw new Error("Treatment plan not found");
    }
    if (plan.status !== "SENT") {
      throw new Error("This offer is no longer awaiting a decision");
    }

    // 1-indexed: this decision counts itself, so the very first decision
    // ever recorded for a plan is `planVersion: 1` — see `PlanDecision.
    // planVersion`'s own schema comment on why this stands in for a real
    // version column `TreatmentPlan` doesn't have.
    const priorDecisionCount = await tx.planDecision.count({ where: { planId } });

    await tx.treatmentPlan.update({ where: { id: planId }, data: { status: decision } });

    await tx.planDecision.create({
      data: {
        clinicId: plan.clinicId,
        planId: plan.id,
        patientId,
        decision,
        // "Immutable copy of what the patient saw" — the pricing summary
        // exactly as `PortalOfferList` rendered it, frozen independent of
        // whatever the plan row is later edited to.
        snapshot: {
          title: plan.title,
          currency: plan.currency,
          totalMinor: plan.totalMinor,
          subtotalMinor: plan.subtotalMinor,
          headlineDiscountMinor: plan.headlineDiscountMinor,
          effectiveDiscountMinor: plan.effectiveDiscountMinor,
          validUntil: plan.validUntil ? plan.validUntil.toISOString() : null,
          statusBeforeDecision: plan.status,
        },
        planVersion: priorDecisionCount + 1,
        declineReason: decision === "DECLINED" ? (declineReason ?? null) : null,
        ipHash,
        userAgent: userAgent ?? undefined,
        tokenId,
      },
    });

    // Best-effort: log this on the patient's most recently created linked
    // Lead, if one exists. `Activity.leadId` is a required foreign key
    // (unlike `Patient.leads`, which can legitimately be empty for a
    // patient who was never converted from a Lead), so a patient with no
    // linked Lead at all simply has nothing for this event to attach to —
    // the plan's own status change and `PlanDecision` row above still
    // happen regardless. Written unconditionally here (unlike the
    // Lead-to-WON move below, which only fires on ACCEPTED) — this is the
    // authoritative "the patient decided" record even if this lead never
    // reaches WON at all (no active WON-kind stage configured, etc.).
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
          type: decision === "ACCEPTED" ? "OFFER_ACCEPTED" : "OFFER_DECLINED",
          body: `Patient ${decision === "ACCEPTED" ? "accepted" : "declined"} the offer "${plan.title}" via the patient portal.`,
          meta: { planId: plan.id, planTitle: plan.title, declineReason: declineReason ?? null },
        },
      });
    }

    return { clinicId: plan.clinicId };
  });

  // Outside the transaction above, and best-effort: `updateLeadStage` runs
  // its own separate transaction (it's a shared, independently-tested
  // function this app's agent-facing UI also calls directly), and a
  // failure here must never roll back the `PlanDecision` already durably
  // recorded — the patient's decision is the primary, already-committed
  // outcome; moving the pipeline forward is a follow-up, not a precondition.
  if (decision === "ACCEPTED") {
    await moveLeadToWonForPatient(clinicId, patientId).catch((err) => {
      console.error(`[portal] failed to move Lead to WON after plan acceptance (patient=${patientId}, plan=${planId}):`, err);
    });
  }

  return { planId, decision };
}

/** Only moves a lead that isn't already WON, and only when the clinic
 * actually has an active WON-kind stage configured — same guard
 * `convertLead` (lib/services/leads.ts) already applies before its own
 * WON transition. Silently no-ops otherwise (no lead, already won, no
 * WON stage) rather than throwing — none of those are failures from this
 * function's own point of view. */
async function moveLeadToWonForPatient(clinicId: string, patientId: string): Promise<void> {
  const lead = await prisma.lead.findFirst({
    where: { clinicId, patientId },
    orderBy: { createdAt: "desc" },
    select: { id: true, stage: { select: { kind: true } } },
  });
  if (!lead || lead.stage.kind === "WON") return;

  const wonStage = await prisma.stage.findFirst({ where: { clinicId, kind: "WON", isActive: true }, orderBy: { sortOrder: "asc" } });
  if (!wonStage) return;

  await updateLeadStage(clinicId, "portal", lead.id, wonStage.id);
}
