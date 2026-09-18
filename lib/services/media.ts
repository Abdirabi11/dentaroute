import crypto from "node:crypto";
import type { PatientMedia } from "@prisma/client";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { prisma } from "@/lib/db";
import { s3Client } from "@/lib/s3";
import type { SavePatientMediaRecordInput } from "@/lib/validation/media-schema";

/* -------------------------------------------------------------------------
 * Task 3.1e — Patient media: direct-to-storage presigned upload/read.
 *
 * ARCHITECTURAL NOTE — where `sharp` actually runs:
 * plan-phase3.md §3.1 calls for `sharp` to convert BMP/PNG X-rays to JPEG
 * and generate a 400px thumbnail on upload, and separately for uploads to
 * go "direct to R2 via presigned PUT... files never transit the Next.js
 * server." Those two requirements are in tension: once a file goes
 * client -> storage directly over a presigned PUT, this Next.js server
 * never sees its bytes at all, so it has nothing to hand `sharp` — running
 * it synchronously here would mean the file transited this server after
 * all, undoing the entire point of presigning.
 *
 * This file therefore only builds the presigned PUT/GET flow and writes
 * the resulting `PatientMedia` row (`thumbnailKey: null`, `mimeType`/
 * `bytes` as uploaded, unconverted). The `sharp` conversion itself belongs
 * in an asynchronous bucket-event handler outside this Next.js
 * deployment — a Cloudflare Worker bound to the bucket's event
 * notifications, or an S3 `ObjectCreated` -> Lambda trigger — which
 * downloads the object the presigned PUT just landed, runs `sharp` to
 * produce a JPEG + thumbnail, uploads those back under a derived key, and
 * `PATCH`es this row's `thumbnailKey` (and, for a converted X-ray,
 * `mimeType`/`bytes`) via an internal API route this task does not build.
 * Until that worker exists, `thumbnailKey` stays null and the grid falls
 * back to the original upload (see `presignMediaRead`'s own note) — a
 * known interim gap, not a bug in this task's own scope.
 * ---------------------------------------------------------------------- */

const UPLOAD_URL_EXPIRY_SECONDS = 300;
const READ_URL_EXPIRY_SECONDS = 300; // plan's own "5-minute TTL, minted per request"

/** Scoped to this module, same reasoning as lib/s3.ts's own `requireEnv`:
 * lib/db.ts's app-wide fail-fast checks (lib/env.ts) can't require this
 * here without breaking every deployment that doesn't use patient media
 * yet, and re-reading `process.env` per call is cheap enough that there's
 * no reason to cache it at import time. */
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`CRITICAL: ${name} is missing — required for patient media storage.`);
  }
  return value;
}

/** A separate bucket from `EXPORT_BUCKET` (lib/s3.ts) — clinical media
 * (X-rays, intraoral photos) is a different retention/access-control
 * surface than a one-off data export, and the plan's own §3.1 "Private
 * bucket only" note treats it as such. Reuses the same `s3Client` (lib/s3.ts)
 * rather than a second `S3Client` instance — one region/credential chain
 * is enough; only the bucket differs. */
function mediaBucket(): string {
  return requireEnv("PATIENT_MEDIA_BUCKET");
}

async function assertPatientBelongsToClinic(clinicId: string, patientId: string): Promise<void> {
  const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { clinicId: true, deletedAt: true } });
  if (!patient || patient.clinicId !== clinicId || patient.deletedAt) {
    throw new Error("Patient not found");
  }
}

// Strips everything but the extension from the caller-supplied file name —
// the key itself is a fresh random id, never the raw name, so a malicious
// `fileName` (path traversal, control characters) never reaches the
// storage key at all.
function safeExtension(fileName: string): string {
  const match = /\.([a-zA-Z0-9]{1,8})$/.exec(fileName);
  return match ? `.${match[1].toLowerCase()}` : "";
}

export interface PresignMediaUploadResult {
  uploadUrl: string;
  storageKey: string;
}

/**
 * Generates a presigned `PutObjectCommand` URL the client PUTs the file to
 * directly — this server never receives the file's bytes. `ContentType`/
 * `ContentLength` are signed into the URL, so R2/S3 itself rejects a PUT
 * whose actual headers don't match what this call approved, not just this
 * function's own validation.
 */
export async function presignMediaUpload(
  clinicId: string,
  patientId: string,
  fileName: string,
  mimeType: string,
  bytes: number,
): Promise<PresignMediaUploadResult> {
  await assertPatientBelongsToClinic(clinicId, patientId);

  const storageKey = `patients/${clinicId}/${patientId}/${crypto.randomUUID()}${safeExtension(fileName)}`;

  const command = new PutObjectCommand({
    Bucket: mediaBucket(),
    Key: storageKey,
    ContentType: mimeType,
    ContentLength: bytes,
    ServerSideEncryption: "AES256",
  });

  const uploadUrl = await getSignedUrl(s3Client, command, { expiresIn: UPLOAD_URL_EXPIRY_SECONDS });
  return { uploadUrl, storageKey };
}

export interface PresignMediaReadResult {
  url: string;
  expiresAt: Date;
}

/**
 * Presigned `GetObjectCommand` URL, 5-minute TTL, minted fresh per call —
 * plan-phase3.md §3.1's own media delivery rule. Deliberately does not
 * write an `AuditLog` entry the way `getPatientById`'s `VIEWED` write does:
 * a patient's media grid can render dozens of thumbnails on one page load,
 * and one audit row per thumbnail would flood the log with no real
 * investigative value — contrast §3.4's WhatsApp transcript view, which
 * *does* require one, because opening a full conversation is a single,
 * meaningful, sensitive action, not a grid re-render. Resolves
 * `thumbnailKey ?? storageKey` — until the deferred sharp worker (see this
 * file's top-of-file note) populates `thumbnailKey`, this necessarily
 * serves the original upload; once it does, callers get the small
 * converted thumbnail automatically, with no change needed here.
 */
export async function presignMediaRead(clinicId: string, mediaId: string): Promise<PresignMediaReadResult> {
  const media = await prisma.patientMedia.findUnique({ where: { id: mediaId }, select: { clinicId: true, storageKey: true, thumbnailKey: true } });
  if (!media || media.clinicId !== clinicId) throw new Error("Media not found");

  const command = new GetObjectCommand({ Bucket: mediaBucket(), Key: media.thumbnailKey ?? media.storageKey });
  const url = await getSignedUrl(s3Client, command, { expiresIn: READ_URL_EXPIRY_SECONDS });

  return { url, expiresAt: new Date(Date.now() + READ_URL_EXPIRY_SECONDS * 1000) };
}

/**
 * Writes the `PatientMedia` row *after* the client's presigned PUT has
 * already succeeded — this is the only step where the upload becomes
 * visible to the rest of the app (the list/grid below only ever reads
 * `PatientMedia` rows, never lists bucket contents directly). Re-validates
 * `patientId` against `clinicId` again here, independently of
 * `presignMediaUpload`'s own check — the two calls are separated by a
 * client-side PUT this server has no visibility into, so nothing carries
 * forward from one call to the other.
 */
export async function savePatientMediaRecord(
  clinicId: string,
  actorId: string,
  input: SavePatientMediaRecordInput,
): Promise<PatientMedia> {
  await assertPatientBelongsToClinic(clinicId, input.patientId);

  if (input.planId) {
    const plan = await prisma.treatmentPlan.findUnique({ where: { id: input.planId }, select: { clinicId: true, patientId: true } });
    if (!plan || plan.clinicId !== clinicId || plan.patientId !== input.patientId) {
      throw new Error("Treatment plan not found");
    }
  }

  return prisma.patientMedia.create({
    data: {
      clinicId,
      patientId: input.patientId,
      planId: input.planId,
      kind: input.kind,
      view: input.view,
      storageKey: input.storageKey,
      mimeType: input.mimeType,
      bytes: input.bytes,
      caption: input.caption,
      uploadedById: actorId,
    },
  });
}

const PATIENT_MEDIA_LIST_SELECT = {
  id: true,
  kind: true,
  view: true,
  mimeType: true,
  bytes: true,
  caption: true,
  createdAt: true,
} as const;

export type PatientMediaRow = Awaited<ReturnType<typeof listPatientMedia>>[number];

/** Newest first, thumbnails-only in spirit — this returns rows, not URLs;
 * `SecureImage.tsx` mints a presigned URL per row on render, never a bulk
 * signed-URL list, so nothing here ever hands out storage access before a
 * grid item actually mounts. */
export function listPatientMedia(clinicId: string, patientId: string) {
  return prisma.patientMedia.findMany({
    where: { clinicId, patientId },
    select: PATIENT_MEDIA_LIST_SELECT,
    orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
  });
}
