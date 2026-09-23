import crypto from "node:crypto";
import type { PatientDocument } from "@prisma/client";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { prisma } from "@/lib/db";
import { s3Client } from "@/lib/s3";
import type { SaveDocumentRecordInput } from "@/lib/validation/document-schema";

/* -------------------------------------------------------------------------
 * Task 3.1 (Phase 3 gap-closure) — Patient documents: passports, consent
 * forms, invoices. Same direct-to-storage presigned upload/read shape as
 * `lib/services/media.ts` (Task 3.1e) — private bucket only, every read a
 * fresh short-lived presigned link — but with no `sharp` conversion step:
 * a document is a read-only record, never resized or re-encoded, so
 * `presignDocumentUpload` -> client PUT -> `saveDocumentRecord` is the
 * whole flow, no server-side processing in between.
 *
 * Reuses `PATIENT_MEDIA_BUCKET` (not a second, separately-provisioned
 * bucket) under its own `patient-documents/` key prefix — this
 * deployment's env only has one patient-storage bucket configured, and a
 * document needs exactly the same privacy/encryption posture `media.ts`
 * already gets from it; a prefix is enough to keep the two kinds of
 * object logically separate without requiring new infrastructure this
 * task has no reason to demand.
 * ---------------------------------------------------------------------- */

const UPLOAD_URL_EXPIRY_SECONDS = 300;
const READ_URL_EXPIRY_SECONDS = 300; // same 5-minute, minted-per-request TTL media.ts already uses

/** Scoped to this module, same reasoning `lib/services/media.ts`'s own
 * `requireEnv` already gives. */
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`CRITICAL: ${name} is missing — required for patient document storage.`);
  }
  return value;
}

function documentBucket(): string {
  return requireEnv("PATIENT_MEDIA_BUCKET");
}

async function assertPatientBelongsToClinic(clinicId: string, patientId: string): Promise<void> {
  const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { clinicId: true, deletedAt: true } });
  if (!patient || patient.clinicId !== clinicId || patient.deletedAt) {
    throw new Error("Patient not found");
  }
}

// Strips everything but the extension from the caller-supplied file name —
// same reasoning `lib/services/media.ts`'s own `safeExtension` gives: the
// storage key is a fresh random id, never the raw name, so a malicious
// `fileName` never reaches the storage key itself.
function safeExtension(fileName: string): string {
  const match = /\.([a-zA-Z0-9]{1,8})$/.exec(fileName);
  return match ? `.${match[1].toLowerCase()}` : "";
}

export interface PresignDocumentUploadResult {
  uploadUrl: string;
  storageKey: string;
}

export async function presignDocumentUpload(
  clinicId: string,
  patientId: string,
  fileName: string,
  mimeType: string,
  bytes: number,
): Promise<PresignDocumentUploadResult> {
  await assertPatientBelongsToClinic(clinicId, patientId);

  const storageKey = `patient-documents/${clinicId}/${patientId}/${crypto.randomUUID()}${safeExtension(fileName)}`;

  const command = new PutObjectCommand({
    Bucket: documentBucket(),
    Key: storageKey,
    ContentType: mimeType,
    ContentLength: bytes,
    ServerSideEncryption: "AES256",
  });

  const uploadUrl = await getSignedUrl(s3Client, command, { expiresIn: UPLOAD_URL_EXPIRY_SECONDS });
  return { uploadUrl, storageKey };
}

export interface PresignDocumentReadResult {
  url: string;
  expiresAt: Date;
}

/** Forces a download rather than an inline navigation — same
 * `ResponseContentDisposition` discipline `lib/s3.ts`'s own
 * `getPresignedDownloadUrl` already uses for a clinic data export, and for
 * the same reason: this can be a scanned passport, and a browser
 * navigating straight to a bare presigned URL is a worse default than an
 * explicit save-as. */
export async function presignDocumentRead(clinicId: string, documentId: string): Promise<PresignDocumentReadResult> {
  const document = await prisma.patientDocument.findUnique({
    where: { id: documentId },
    select: { clinicId: true, storageKey: true, fileName: true },
  });
  if (!document || document.clinicId !== clinicId) throw new Error("Document not found");

  const command = new GetObjectCommand({
    Bucket: documentBucket(),
    Key: document.storageKey,
    ResponseContentDisposition: `attachment; filename="${document.fileName.replace(/"/g, "")}"`,
  });
  const url = await getSignedUrl(s3Client, command, { expiresIn: READ_URL_EXPIRY_SECONDS });

  return { url, expiresAt: new Date(Date.now() + READ_URL_EXPIRY_SECONDS * 1000) };
}

/**
 * Writes the `PatientDocument` row *after* the client's presigned PUT has
 * already succeeded — same "never a row pointing at nothing" discipline
 * `savePatientMediaRecord` (lib/services/media.ts) already establishes,
 * even though there's no conversion step here to make that window longer;
 * a client that calls this without ever actually PUTting the file is still
 * a row pointing at an object that was never written.
 */
export async function saveDocumentRecord(clinicId: string, actorId: string, input: SaveDocumentRecordInput): Promise<PatientDocument> {
  await assertPatientBelongsToClinic(clinicId, input.patientId);

  return prisma.patientDocument.create({
    data: {
      clinicId,
      patientId: input.patientId,
      kind: input.kind,
      storageKey: input.storageKey,
      fileName: input.fileName,
      bytes: input.bytes,
      uploadedById: actorId,
    },
  });
}

const PATIENT_DOCUMENT_LIST_SELECT = {
  id: true,
  kind: true,
  fileName: true,
  bytes: true,
  createdAt: true,
} as const;

export type PatientDocumentRow = Awaited<ReturnType<typeof listPatientDocuments>>[number];

export function listPatientDocuments(clinicId: string, patientId: string) {
  return prisma.patientDocument.findMany({
    where: { clinicId, patientId },
    select: PATIENT_DOCUMENT_LIST_SELECT,
    orderBy: { createdAt: "desc" },
  });
}

/** Deletes the DB row first, then best-effort removes the S3 object —
 * same order/tradeoff `convertImageForStorage`'s own raw-original cleanup
 * (lib/services/media.ts) accepts: a failed bucket delete leaves an
 * orphaned object (wasted storage, not a correctness problem), while a
 * failed DB delete after a successful bucket delete would instead leave a
 * row pointing at nothing — the worse of the two failure modes. */
export async function deleteDocument(clinicId: string, documentId: string): Promise<void> {
  const document = await prisma.patientDocument.findUnique({
    where: { id: documentId },
    select: { clinicId: true, storageKey: true },
  });
  if (!document || document.clinicId !== clinicId) throw new Error("Document not found");

  await prisma.patientDocument.delete({ where: { id: documentId } });

  await s3Client.send(new DeleteObjectCommand({ Bucket: documentBucket(), Key: document.storageKey })).catch(() => {
    // Best-effort — see this function's own doc comment.
  });
}
