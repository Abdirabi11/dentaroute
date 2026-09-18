"use server";

import { z } from "zod";
import { requireAdminUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { mergePatientsSchema, revertMergeSchema } from "@/lib/validation/merge-schema";
import {
  dismissDuplicateCandidate as dismissDuplicateCandidateService,
  listDuplicateCandidates as listDuplicateCandidatesService,
  listPatientMerges as listPatientMergesService,
  mergePatients as mergePatientsService,
  revertMerge as revertMergeService,
  runDuplicateSweep as runDuplicateSweepService,
  type DuplicateCandidateRow,
  type PatientMergeListRow,
} from "@/lib/services/duplicates";

/* -------------------------------------------------------------------------
 * Task 3.2a/3.2b — Duplicate sweep Server Actions. `requireAdminUser`, not
 * `requireSessionUser` — plan-phase3.md §3.2 is explicit that merging
 * clinical records is ADMIN-only, and running the sweep that populates the
 * review queue driving that decision belongs to the same boundary.
 * ---------------------------------------------------------------------- */

const triggerDuplicateSweepSchema = z.object({});

export const triggerDuplicateSweep = createSafeAction(triggerDuplicateSweepSchema, requireAdminUser, async (_input, user) => {
  return runDuplicateSweepService(user.clinicId);
});

export interface DuplicateCandidatePatientDto {
  id: string;
  firstName: string;
  lastName: string;
  phoneE164: string | null;
  email: string | null;
  countryCode: string | null;
  completeness: number;
  birthDate: string | null;
  passportNo: string | null;
}

export interface DuplicateCandidateDto {
  id: string;
  score: number;
  signals: unknown;
  status: string;
  reviewedById: string | null;
  reviewedAt: string | null;
  patientA: DuplicateCandidatePatientDto;
  patientB: DuplicateCandidatePatientDto;
}

function toDuplicateCandidatePatientDto(patient: DuplicateCandidateRow["patientA"]): DuplicateCandidatePatientDto {
  return {
    id: patient.id,
    firstName: patient.firstName,
    lastName: patient.lastName,
    phoneE164: patient.phoneE164,
    email: patient.email,
    countryCode: patient.countryCode,
    completeness: patient.completeness,
    birthDate: patient.birthDate ? patient.birthDate.toISOString() : null,
    passportNo: patient.passportNo,
  };
}

function toDuplicateCandidateDto(row: DuplicateCandidateRow): DuplicateCandidateDto {
  return {
    id: row.id,
    score: row.score,
    signals: row.signals,
    status: row.status,
    reviewedById: row.reviewedById,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    patientA: toDuplicateCandidatePatientDto(row.patientA),
    patientB: toDuplicateCandidatePatientDto(row.patientB),
  };
}

/** Plain read (page-load fetch, not a form submission) — same reasoning as
 * every other `list*` action in app/actions/patients.ts. `status` is
 * optional and validated the same way `getPatientById`'s id param is,
 * without a full `createSafeAction` wrapper since there's no field-level
 * error to report back for a page's own query param. */
export async function listDuplicateCandidates(status?: "PENDING" | "MERGED" | "DISMISSED"): Promise<DuplicateCandidateDto[]> {
  const sessionUser = await requireAdminUser();
  const rows = await listDuplicateCandidatesService(sessionUser.clinicId, status);
  return rows.map(toDuplicateCandidateDto);
}

/* -------------------------------------------------------------------------
 * Task 3.2c — Merge/revert Server Actions. `requireAdminUser`, matching
 * this task's own CRITICAL instruction and plan-phase3.md §3.2's "ADMIN-
 * only. Merging clinical records is not an agent action."
 * ---------------------------------------------------------------------- */

export const mergePatients = createSafeAction(mergePatientsSchema, requireAdminUser, async (input, user) => {
  return mergePatientsService(user.clinicId, user.id, input.survivorId, input.mergedId, input.fieldChoices);
});

export const revertMerge = createSafeAction(revertMergeSchema, requireAdminUser, async ({ mergeId }, user) => {
  await revertMergeService(user.clinicId, user.id, mergeId);
  return { mergeId };
});

/* -------------------------------------------------------------------------
 * Task 3.2d — dismiss + merge history, for the review queue and history UI.
 * ---------------------------------------------------------------------- */

const dismissDuplicateCandidateSchema = z.object({ candidateId: z.string().min(1) });

export const dismissDuplicateCandidate = createSafeAction(dismissDuplicateCandidateSchema, requireAdminUser, async ({ candidateId }, user) => {
  await dismissDuplicateCandidateService(user.clinicId, user.id, candidateId);
  return { candidateId };
});

export interface PatientMergeListRowDto {
  id: string;
  survivorId: string;
  survivorName: string;
  mergedId: string;
  mergedName: string;
  performedByName: string;
  reason: string | null;
  createdAt: string;
  revertedAt: string | null;
  revertedByName: string | null;
  revertBlocked: boolean;
}

function toPatientMergeListRowDto(row: PatientMergeListRow): PatientMergeListRowDto {
  return {
    id: row.id,
    survivorId: row.survivorId,
    survivorName: row.survivorName,
    mergedId: row.mergedId,
    mergedName: row.mergedName,
    performedByName: row.performedByName,
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
    revertedAt: row.revertedAt ? row.revertedAt.toISOString() : null,
    revertedByName: row.revertedByName,
    revertBlocked: row.revertBlocked,
  };
}

/** Plain read, same reasoning as `listDuplicateCandidates` above. */
export async function listPatientMerges(): Promise<PatientMergeListRowDto[]> {
  const sessionUser = await requireAdminUser();
  const rows = await listPatientMergesService(sessionUser.clinicId);
  return rows.map(toPatientMergeListRowDto);
}
