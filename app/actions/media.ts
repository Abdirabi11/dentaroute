"use server";

import { requireSessionUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { assertNotDemoClinic } from "@/lib/demo";
import {
  listPatientMediaSchema,
  presignMediaReadSchema,
  presignMediaUploadSchema,
  savePatientMediaRecordSchema,
} from "@/lib/validation/media-schema";
import {
  listPatientMedia as listPatientMediaService,
  presignMediaRead as presignMediaReadService,
  presignMediaUpload as presignMediaUploadService,
  savePatientMediaRecord as savePatientMediaRecordService,
  type PatientMediaRow,
} from "@/lib/services/media";

/* -------------------------------------------------------------------------
 * Task 3.1e — Patient media Server Actions. `requireSessionUser`, not
 * `requireAdminUser` — same reasoning as app/actions/patients.ts: patient
 * media is clinic-wide CRM/clinical data any agent can work with, not one
 * of this app's ADMIN-only exceptions.
 * ---------------------------------------------------------------------- */

export const presignMediaUpload = createSafeAction(presignMediaUploadSchema, requireSessionUser, async (input, user) => {
  assertNotDemoClinic(user.clinicId, "Uploading files");
  return presignMediaUploadService(user.clinicId, input.patientId, input.fileName, input.mimeType, input.bytes);
});

export const presignMediaRead = createSafeAction(presignMediaReadSchema, requireSessionUser, async ({ mediaId, size }, user) => {
  const result = await presignMediaReadService(user.clinicId, mediaId, size);
  // ISO-string DTO — this codebase never returns a raw `Date` from a
  // Server Action (see app/actions/patients.ts's own `PatientDto` note).
  return { url: result.url, expiresAt: result.expiresAt.toISOString() };
});

export interface PatientMediaDto {
  id: string;
  kind: string;
  view: string | null;
  mimeType: string;
  bytes: number;
  caption: string | null;
  createdAt: string;
}

function toPatientMediaDto(media: PatientMediaRow): PatientMediaDto {
  return {
    id: media.id,
    kind: media.kind,
    view: media.view,
    mimeType: media.mimeType,
    bytes: media.bytes,
    caption: media.caption,
    createdAt: media.createdAt.toISOString(),
  };
}

export const savePatientMediaRecord = createSafeAction(savePatientMediaRecordSchema, requireSessionUser, async (input, user) => {
  assertNotDemoClinic(user.clinicId, "Uploading files");
  const media = await savePatientMediaRecordService(user.clinicId, user.id, input);
  return { id: media.id };
});

/** Plain read (page-load fetch, not a form submission) — same reasoning as
 * app/actions/patients.ts's `listPatientEnquiries`/`listPatientTreatmentPlans`. */
export async function listPatientMedia(patientId: string): Promise<PatientMediaDto[]> {
  const sessionUser = await requireSessionUser();
  listPatientMediaSchema.parse({ patientId });
  const rows = await listPatientMediaService(sessionUser.clinicId, patientId);
  return rows.map(toPatientMediaDto);
}
