"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireAdminUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { assertNotDemoClinic } from "@/lib/demo";

/* -------------------------------------------------------------------------
 * Phase 2 Task 21 — Data Import admin UI. *** CRITICAL: strictly ADMIN-only,
 * same as Reports (Task 19) — no separate permission flag, `requireAdminUser()`
 * on every action. ***
 *
 * `clinicId` is never accepted as client input here (unlike the task
 * brief's own `startImportBatch(clinicId)`/`getImportProgress(clinicId)`
 * naming) — every other admin action in this app (`getClinicMetrics`,
 * `getTodaysLegs`) derives it from `requireAdminUser()`'s own session user
 * instead of trusting a value the client could tamper with, and there's no
 * reason for this feature to be the one exception. `batchId`/a Patient's
 * `internalId` are still real per-row ids that must come from the client —
 * those are ownership-checked against `user.clinicId` inside each handler,
 * the same way `getOperationById` checks a requested id belongs to the
 * caller's own clinic.
 * ---------------------------------------------------------------------- */

const IMPORT_PAGE_PATH = "/admin/import";

export interface ImportBatchDto {
  id: string;
  status: string;
  totalFetched: number;
  totalCreated: number;
  totalUpdated: number;
  totalSkipped: number;
  totalErrored: number;
  startedAt: string;
  completedAt: string | null;
}

export interface ImportRecordDto {
  id: string;
  entityType: string;
  externalId: string;
  status: string;
  errorMessage: string | null;
  createdAt: string;
}

/** A `SKIPPED_DUPLICATE` record's `internalId` points at the *existing*
 * Patient it matched — enriched with just enough of that Patient's own
 * identity for the Resolution Panel to show something an admin can act on,
 * without the client needing a second round-trip. */
export interface ImportDuplicateRecordDto extends ImportRecordDto {
  matchedPatient: { id: string; firstName: string; lastName: string; phone: string | null; email: string | null } | null;
}

export interface ImportProgressDto {
  batch: ImportBatchDto | null;
  erroredRecords: ImportRecordDto[];
  duplicateRecords: ImportDuplicateRecordDto[];
}

function toBatchDto(batch: {
  id: string;
  status: string;
  totalFetched: number;
  totalCreated: number;
  totalUpdated: number;
  totalSkipped: number;
  totalErrored: number;
  startedAt: Date;
  completedAt: Date | null;
}): ImportBatchDto {
  return {
    id: batch.id,
    status: batch.status,
    totalFetched: batch.totalFetched,
    totalCreated: batch.totalCreated,
    totalUpdated: batch.totalUpdated,
    totalSkipped: batch.totalSkipped,
    totalErrored: batch.totalErrored,
    startedAt: batch.startedAt.toISOString(),
    completedAt: batch.completedAt ? batch.completedAt.toISOString() : null,
  };
}

// A clinic runs at most one import at a time — `getImportProgress` only
// ever surfaces "the most recent batch", so a second, concurrent batch
// would just silently orphan the first one's progress rather than run
// alongside it usefully.
const ACTIVE_BATCH_STATUSES = ["PENDING", "RUNNING", "PAUSED"] as const;

/** Starts a new MedicalCRM import for the caller's own clinic. Refuses to
 * start a second one while an existing batch is still active — see
 * `ACTIVE_BATCH_STATUSES` above. */
export const startImportBatch = createSafeAction(z.object({}), requireAdminUser, async (_input, user) => {
  // `ImportRecord` is unique across every clinic, so a demo import could
  // collide with a real clinic's.
  assertNotDemoClinic(user.clinicId, "Importing data");

  const existingActive = await prisma.importBatch.findFirst({
    where: { clinicId: user.clinicId, status: { in: [...ACTIVE_BATCH_STATUSES] } },
    select: { id: true },
  });
  if (existingActive) {
    throw new Error("An import is already in progress for this clinic");
  }

  const batch = await prisma.importBatch.create({
    data: { clinicId: user.clinicId, startedById: user.id, status: "RUNNING" },
  });

  revalidatePath(IMPORT_PAGE_PATH);
  return toBatchDto(batch);
});

const batchIdSchema = z.object({ id: z.string().min(1) });

export const pauseImportBatch = createSafeAction(batchIdSchema, requireAdminUser, async ({ id }, user) => {
  const batch = await prisma.importBatch.findUnique({ where: { id } });
  if (!batch || batch.clinicId !== user.clinicId) throw new Error("Import batch not found");
  if (batch.status !== "RUNNING") throw new Error("Only a running import can be paused");

  const updated = await prisma.importBatch.update({ where: { id }, data: { status: "PAUSED" } });
  revalidatePath(IMPORT_PAGE_PATH);
  return toBatchDto(updated);
});

export const resumeImportBatch = createSafeAction(batchIdSchema, requireAdminUser, async ({ id }, user) => {
  const batch = await prisma.importBatch.findUnique({ where: { id } });
  if (!batch || batch.clinicId !== user.clinicId) throw new Error("Import batch not found");
  if (batch.status !== "PAUSED") throw new Error("Only a paused import can be resumed");

  const updated = await prisma.importBatch.update({ where: { id }, data: { status: "RUNNING" } });
  revalidatePath(IMPORT_PAGE_PATH);
  return toBatchDto(updated);
});

/** Not `createSafeAction`-wrapped — same reasoning as `getTodaysLegs`/
 * `getClinicMetrics`: a plain read, polled from the Client Component every
 * few seconds while a batch is `RUNNING`, with no client input to
 * validate. */
export async function getImportProgress(): Promise<ImportProgressDto> {
  const user = await requireAdminUser();

  const batch = await prisma.importBatch.findFirst({
    where: { clinicId: user.clinicId },
    orderBy: { startedAt: "desc" },
  });

  if (!batch) {
    return { batch: null, erroredRecords: [], duplicateRecords: [] };
  }

  const [erroredRows, duplicateRows] = await Promise.all([
    prisma.importRecord.findMany({
      where: { importBatchId: batch.id, status: "ERRORED" },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    prisma.importRecord.findMany({
      where: { importBatchId: batch.id, status: "SKIPPED_DUPLICATE" },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
  ]);

  const matchedPatientIds = duplicateRows.map((row) => row.internalId).filter((id): id is string => !!id);
  const matchedPatients =
    matchedPatientIds.length > 0
      ? await prisma.patient.findMany({
          where: { id: { in: matchedPatientIds } },
          select: { id: true, firstName: true, lastName: true, phone: true, email: true },
        })
      : [];
  const matchedPatientById = new Map(matchedPatients.map((patient) => [patient.id, patient]));

  return {
    batch: toBatchDto(batch),
    erroredRecords: erroredRows.map((row) => ({
      id: row.id,
      entityType: row.entityType,
      externalId: row.externalId,
      status: row.status,
      errorMessage: row.errorMessage,
      createdAt: row.createdAt.toISOString(),
    })),
    duplicateRecords: duplicateRows.map((row) => ({
      id: row.id,
      entityType: row.entityType,
      externalId: row.externalId,
      status: row.status,
      errorMessage: row.errorMessage,
      createdAt: row.createdAt.toISOString(),
      matchedPatient: row.internalId ? matchedPatientById.get(row.internalId) ?? null : null,
    })),
  };
}
