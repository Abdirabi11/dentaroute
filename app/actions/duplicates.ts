"use server";

import { z } from "zod";
import { requireAdminUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { mergePatientsSchema, revertMergeSchema } from "@/lib/validation/merge-schema";
import {
  listDuplicateCandidates as listDuplicateCandidatesService,
  mergePatients as mergePatientsService,
  revertMerge as revertMergeService,
  runDuplicateSweep as runDuplicateSweepService,
  type DuplicateCandidateRow,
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

function toDuplicateCandidateDto(row: DuplicateCandidateRow): DuplicateCandidateDto {
  return {
    id: row.id,
    score: row.score,
    signals: row.signals,
    status: row.status,
    reviewedById: row.reviewedById,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    patientA: row.patientA,
    patientB: row.patientB,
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
