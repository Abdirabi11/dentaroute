"use server";

import { revalidatePath } from "next/cache";
import { createSafeAction } from "@/lib/safe-action";
import { requireDoctorUser, requireSessionUser } from "@/lib/session";
import { listDoctorQueue, recordDoctorDecision as recordDoctorDecisionService, sendLeadToDoctor, type DoctorQueueRow } from "@/lib/services/doctor";
import { recordDoctorDecisionSchema, sendToDoctorSchema } from "@/lib/validation/doctor-schema";

/** Answers that count as "yes" on a YES_NO medical question. */
const YES_VALUES = new Set(["yes", "true", "1", "evet"]);

export interface DoctorQueueCardDto {
  leadId: string;
  patientId: string | null;
  name: string | null;
  age: number | null;
  gender: string | null;
  country: string | null;
  weightKg: number | null;
  heightCm: number | null;
  services: { nameEn: string; nameTr: string | null }[];
  treatmentInterest: string | null;
  urgency: string | null;
  source: string;
  campaign: string | null;
  agentName: string | null;
  stage: { name: string; color: string };
  sentAt: string;
  latestNote: { body: string; createdAt: string } | null;
  /** Critical questions answered "yes" — shown as a red banner. */
  redFlags: { textEn: string; textTr: string | null; detail: string | null }[];
  /** Other "yes" answers — shown quietly under the flags. */
  otherYes: { textEn: string; textTr: string | null; detail: string | null }[];
  media: { id: string; kind: string; view: string | null; caption: string | null }[];
}

function ageFrom(birthDate: Date | null, stored: number | null): number | null {
  if (!birthDate) return stored;
  const now = new Date();
  let age = now.getUTCFullYear() - birthDate.getUTCFullYear();
  const beforeBirthday =
    now.getUTCMonth() < birthDate.getUTCMonth() || (now.getUTCMonth() === birthDate.getUTCMonth() && now.getUTCDate() < birthDate.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

function toFlag(answer: { textEn: string; textTr: string | null; detail: string | null }) {
  return { textEn: answer.textEn, textTr: answer.textTr, detail: answer.detail };
}

function toCardDto(row: DoctorQueueRow): DoctorQueueCardDto {
  const yesAnswers = (row.patient?.answers ?? [])
    .filter((answer) => YES_VALUES.has((answer.value ?? "").trim().toLowerCase()))
    .sort((a, b) => a.question.sortOrder - b.question.sortOrder)
    .map((answer) => ({ textEn: answer.question.textEn, textTr: answer.question.textTr, detail: answer.detail, critical: answer.question.isCritical }));
  const note = row.activities[0];
  return {
    leadId: row.id,
    patientId: row.patient?.id ?? null,
    name: row.fullName,
    age: ageFrom(row.patient?.birthDate ?? null, row.patient?.age ?? null),
    gender: row.gender,
    country: row.country,
    weightKg: row.patient?.weightKg ?? null,
    heightCm: row.patient?.heightCm ?? null,
    services: row.services.map(({ service }) => service),
    treatmentInterest: row.treatmentInterest,
    urgency: row.urgency,
    source: row.source.name,
    campaign: row.attribution?.campaignName ?? null,
    agentName: row.assignedTo?.name || row.assignedTo?.email || null,
    stage: row.stage,
    sentAt: (row.readyForDoctorAt ?? new Date()).toISOString(),
    latestNote: note?.body ? { body: note.body, createdAt: note.createdAt.toISOString() } : null,
    redFlags: yesAnswers.filter((a) => a.critical).map(toFlag),
    otherYes: yesAnswers.filter((a) => !a.critical).map(toFlag),
    media: (row.patient?.media ?? []).map((media) => ({ id: media.id, kind: media.kind, view: media.view, caption: media.caption })),
  };
}

/** The doctor's review stack, oldest handoff first. */
export async function getDoctorQueue(): Promise<DoctorQueueCardDto[]> {
  const user = await requireDoctorUser();
  return (await listDoctorQueue(user.clinicId)).map(toCardDto);
}

/** Agent handoff from the lead page. Any clinic member can send. */
export const sendToDoctor = createSafeAction(sendToDoctorSchema, requireSessionUser, async ({ leadId }, user) => {
  await sendLeadToDoctor(user.clinicId, user.id, leadId);
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/doctor");
  return { leadId };
});

export const recordDoctorDecision = createSafeAction(recordDoctorDecisionSchema, requireDoctorUser, async (input, user) => {
  await recordDoctorDecisionService(user.clinicId, user.id, input);
  revalidatePath(`/leads/${input.leadId}`);
  revalidatePath("/doctor");
  return { leadId: input.leadId, decision: input.decision };
});
