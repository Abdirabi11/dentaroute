import type { MediaKind, Prisma, StageKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import { NOT_COPILOT_NOTE } from "@/lib/services/copilot-note";
import { ensureLeadPatient, updateLeadStage } from "@/lib/services/leads";
import { createTask } from "@/lib/services/tasks";

/* -------------------------------------------------------------------------
 * Doctor triage. Agents collect X-rays/photos, then press "Send to Doctor";
 * the lead waits in the doctor's review stack (/doctor) until he picks one
 * of three answers:
 *
 *   PLAN           the case is plannable — the agent gets a task to build
 *                  the offer (or the doctor opens the builder himself);
 *   NEED_XRAY      imaging isn't good enough — back to the agent with a
 *                  task, lead moves to the "awaiting X-ray" stage;
 *   NOT_CANDIDATE  not treatable here — lead moves to the "not suitable"
 *                  LOST stage.
 *
 * Stages have no stable code column, so the stages these moves target are
 * found by name, the same workaround lib/services/leads.ts already uses for
 * "awaiting decision". A clinic that renamed them simply keeps the lead's
 * current stage — the decision itself is still recorded.
 * ---------------------------------------------------------------------- */

export const DOCTOR_DECISIONS = ["PLAN", "NEED_XRAY", "NOT_CANDIDATE"] as const;
export type DoctorDecision = (typeof DOCTOR_DECISIONS)[number];

const REVIEW_STAGE_HINT = "planning"; // "Treatment & price planning"
const AWAITING_XRAY_STAGE_HINT = "x-ray"; // "Pre-evaluation / awaiting X-ray"
const NOT_SUITABLE_STAGE_HINT = "not suitable"; // "Not suitable" (LOST)

/** Imaging kinds shown first in the doctor's viewer. */
const XRAY_KINDS: MediaKind[] = ["PANORAMIC", "CBCT", "PERIAPICAL"];

/** How soon the agent's follow-up task is due after the doctor decides. */
const FOLLOW_UP_HOURS = 4;

async function findStageByHint(clinicId: string, hint: string, kind?: StageKind): Promise<string | null> {
  const stage = await prisma.stage.findFirst({
    where: { clinicId, isActive: true, name: { contains: hint, mode: "insensitive" }, ...(kind ? { kind } : {}) },
    orderBy: { sortOrder: "asc" },
    select: { id: true },
  });
  return stage?.id ?? null;
}

/** Moves the lead through `updateLeadStage` (so metrics, SLA and the
 * STAGE_CHANGE activity all behave exactly like a manual move), unless it's
 * already there or the clinic has no matching stage. */
async function moveToStage(clinicId: string, actorId: string, leadId: string, stageId: string | null): Promise<void> {
  if (!stageId) return;
  const lead = await prisma.lead.findUnique({ where: { id: leadId }, select: { stageId: true } });
  if (lead && lead.stageId !== stageId) await updateLeadStage(clinicId, actorId, leadId, stageId);
}

/* ------------------------------------------------------------ agent side */

/**
 * The agent's handoff. Requires at least one uploaded image on the lead's
 * patient record — the doctor can't judge a case without one. Re-sending a
 * lead the doctor already answered clears that old answer.
 */
export async function sendLeadToDoctor(clinicId: string, actorId: string, leadId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({
      where: { id: leadId },
      select: { clinicId: true, stageId: true, readyForDoctorAt: true, doctorDecidedAt: true },
    });
    if (!lead || lead.clinicId !== clinicId) throw new Error("Lead not found");
    if (lead.readyForDoctorAt && !lead.doctorDecidedAt) return; // already waiting

    const patientId = await ensureLeadPatient(tx, leadId);
    const mediaCount = await tx.patientMedia.count({ where: { patientId } });
    if (mediaCount === 0) throw new Error("Upload an X-ray or photo before sending to the doctor");

    await tx.lead.update({
      where: { id: leadId },
      data: { readyForDoctorAt: new Date(), doctorDecision: null, doctorDecidedAt: null, lastActivityAt: new Date() },
    });
    await tx.activity.create({
      data: { clinicId, leadId, userId: actorId, type: "SENT_TO_DOCTOR", meta: { mediaCount } },
    });
  });

  await moveToStage(clinicId, actorId, leadId, await findStageByHint(clinicId, REVIEW_STAGE_HINT, "ACTIVE"));
}

/* ----------------------------------------------------------- doctor side */

const QUEUE_SELECT = {
  id: true,
  fullName: true,
  gender: true,
  country: true,
  treatmentInterest: true,
  urgency: true,
  hasXray: true,
  readyForDoctorAt: true,
  stage: { select: { name: true, color: true } },
  source: { select: { name: true } },
  assignedTo: { select: { name: true, email: true } },
  attribution: { select: { campaignName: true } },
  services: { select: { service: { select: { nameEn: true, nameTr: true } } } },
  activities: {
    where: { type: "NOTE", ...NOT_COPILOT_NOTE },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { body: true, createdAt: true },
  },
  patient: {
    select: {
      id: true,
      age: true,
      birthDate: true,
      weightKg: true,
      heightCm: true,
      answers: {
        select: {
          value: true,
          detail: true,
          question: { select: { textEn: true, textTr: true, isCritical: true, sortOrder: true } },
        },
      },
      media: {
        select: { id: true, kind: true, view: true, caption: true, createdAt: true, mimeType: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      },
    },
  },
} satisfies Prisma.LeadSelect;

export type DoctorQueueRow = Prisma.LeadGetPayload<{ select: typeof QUEUE_SELECT }>;

/** Waiting for the doctor, oldest handoff first (first in, first seen). */
export async function listDoctorQueue(clinicId: string): Promise<DoctorQueueRow[]> {
  const rows = await prisma.lead.findMany({
    where: { clinicId, readyForDoctorAt: { not: null }, doctorDecidedAt: null },
    orderBy: { readyForDoctorAt: "asc" },
    select: QUEUE_SELECT,
  });
  // X-rays before ordinary photos; videos can't be judged in a still viewer.
  for (const row of rows) {
    if (!row.patient) continue;
    row.patient.media = row.patient.media
      .filter((media) => media.mimeType.startsWith("image/"))
      .sort((a, b) => Number(XRAY_KINDS.includes(b.kind)) - Number(XRAY_KINDS.includes(a.kind)));
  }
  return rows;
}

export interface DoctorDecisionInput {
  leadId: string;
  decision: DoctorDecision;
  reason?: string;
  note?: string;
}

const TASK_TITLE: Partial<Record<DoctorDecision, string>> = {
  PLAN: "Doctor approved — prepare the treatment offer",
  NEED_XRAY: "Doctor needs a better X-ray",
};

/**
 * Records the doctor's answer: clears `readyForDoctorAt` (the lead leaves
 * the stack), stamps the decision, logs a DOCTOR_DECISION activity, then
 * hands the follow-up to the lead's agent (a task) and moves the stage.
 * Guarded so a double tap, or two doctors, can't decide the same lead twice.
 */
export async function recordDoctorDecision(clinicId: string, doctorId: string, input: DoctorDecisionInput): Promise<void> {
  const lead = await prisma.$transaction(async (tx) => {
    const { count } = await tx.lead.updateMany({
      where: { id: input.leadId, clinicId, readyForDoctorAt: { not: null }, doctorDecidedAt: null },
      data: { readyForDoctorAt: null, doctorDecision: input.decision, doctorDecidedAt: new Date(), lastActivityAt: new Date() },
    });
    if (count === 0) throw new Error("This patient was already reviewed");

    await tx.activity.create({
      data: {
        clinicId,
        leadId: input.leadId,
        userId: doctorId,
        type: "DOCTOR_DECISION",
        body: input.note || null,
        meta: { decision: input.decision, reason: input.reason ?? null },
      },
    });
    return tx.lead.findUniqueOrThrow({ where: { id: input.leadId }, select: { assignedToId: true, fullName: true } });
  });

  const title = TASK_TITLE[input.decision];
  if (title) {
    const details = [input.reason, input.note].filter(Boolean).join(" — ");
    await createTask(clinicId, doctorId, {
      leadId: input.leadId,
      title,
      description: details || undefined,
      type: input.decision === "NEED_XRAY" ? "WHATSAPP" : "GENERIC",
      dueAt: new Date(Date.now() + FOLLOW_UP_HOURS * 60 * 60 * 1000),
      assignedToId: lead.assignedToId ?? undefined,
    });
  }

  if (input.decision === "NEED_XRAY") {
    await moveToStage(clinicId, doctorId, input.leadId, await findStageByHint(clinicId, AWAITING_XRAY_STAGE_HINT, "ACTIVE"));
  } else if (input.decision === "NOT_CANDIDATE") {
    const stageId =
      (await findStageByHint(clinicId, NOT_SUITABLE_STAGE_HINT, "LOST")) ??
      (await prisma.stage.findFirst({ where: { clinicId, kind: "LOST", isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true } }))?.id ??
      null;
    await moveToStage(clinicId, doctorId, input.leadId, stageId);
  }
}
