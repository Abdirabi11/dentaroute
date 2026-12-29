"use server";

import { requireSessionUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { assertNotDemoClinic } from "@/lib/demo";
import {
  deleteDocumentSchema,
  listPatientDocumentsSchema,
  presignDocumentReadSchema,
  presignDocumentUploadSchema,
  saveDocumentRecordSchema,
} from "@/lib/validation/document-schema";
import {
  deleteDocument as deleteDocumentService,
  listPatientDocuments as listPatientDocumentsService,
  presignDocumentRead as presignDocumentReadService,
  presignDocumentUpload as presignDocumentUploadService,
  saveDocumentRecord as saveDocumentRecordService,
  type PatientDocumentRow,
} from "@/lib/services/documents";

/* -------------------------------------------------------------------------
 * Task 3.1 (Phase 3 gap-closure) — Patient documents Server Actions.
 * `requireSessionUser`, not `requireAdminUser` — same reasoning
 * app/actions/media.ts already gives: patient documents are clinic-wide
 * CRM/clinical data any agent can work with, not one of this app's
 * ADMIN-only exceptions.
 * ---------------------------------------------------------------------- */

export const presignDocumentUpload = createSafeAction(presignDocumentUploadSchema, requireSessionUser, async (input, user) => {
  assertNotDemoClinic(user.clinicId, "Uploading files");
  return presignDocumentUploadService(user.clinicId, input.patientId, input.fileName, input.mimeType, input.bytes);
});

export const presignDocumentRead = createSafeAction(presignDocumentReadSchema, requireSessionUser, async ({ documentId }, user) => {
  const result = await presignDocumentReadService(user.clinicId, documentId);
  // ISO-string DTO — this codebase never returns a raw `Date` from a
  // Server Action (see app/actions/patients.ts's own `PatientDto` note).
  return { url: result.url, expiresAt: result.expiresAt.toISOString() };
});

export const saveDocumentRecord = createSafeAction(saveDocumentRecordSchema, requireSessionUser, async (input, user) => {
  assertNotDemoClinic(user.clinicId, "Uploading files");
  const document = await saveDocumentRecordService(user.clinicId, user.id, input);
  return { id: document.id };
});

export interface PatientDocumentDto {
  id: string;
  kind: string;
  fileName: string;
  bytes: number;
  createdAt: string;
}

function toPatientDocumentDto(document: PatientDocumentRow): PatientDocumentDto {
  return {
    id: document.id,
    kind: document.kind,
    fileName: document.fileName,
    bytes: document.bytes,
    createdAt: document.createdAt.toISOString(),
  };
}

/** Plain read (page-load fetch, not a form submission) — same reasoning
 * app/actions/media.ts's own `listPatientMedia` already gives. */
export async function listPatientDocuments(patientId: string): Promise<PatientDocumentDto[]> {
  const sessionUser = await requireSessionUser();
  listPatientDocumentsSchema.parse({ patientId });
  const rows = await listPatientDocumentsService(sessionUser.clinicId, patientId);
  return rows.map(toPatientDocumentDto);
}

export const deleteDocument = createSafeAction(deleteDocumentSchema, requireSessionUser, async ({ documentId }, user) => {
  await deleteDocumentService(user.clinicId, documentId);
  return { id: documentId };
});
