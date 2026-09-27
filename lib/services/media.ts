import crypto from "node:crypto";
import type { PatientMedia } from "@prisma/client";
import sharp from "sharp";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { prisma } from "@/lib/db";
import { s3Client } from "@/lib/s3";
import type { SavePatientMediaRecordInput } from "@/lib/validation/media-schema";

/* -------------------------------------------------------------------------
 * Task 3.1e / Phase 3 follow-up — Patient media: direct-to-storage presigned
 * upload/read, plus the `sharp` conversion plan-phase3.md §3.1 calls for
 * ("BMP/PNG X-rays to JPEG, plus a 400px thumbnail").
 *
 * ARCHITECTURAL NOTE — where `sharp` actually runs:
 * the raw file itself still goes client -> storage directly over a
 * presigned PUT (`presignMediaUpload` below) — this server never receives
 * those bytes in-flight, so the "files never transit the Next.js server"
 * upload path is unchanged. `sharp` instead runs a moment later, inside
 * `savePatientMediaRecord` — the one call the client already makes *after*
 * its PUT succeeds, to tell this app the upload happened. That handler
 * downloads the object the client just landed (one authenticated GET, not
 * a client-supplied buffer), converts it, and uploads the JPEG + thumbnail
 * back under derived keys before writing the `PatientMedia` row — so the
 * row is created already pointing at the converted files, never a
 * transient unconverted state a reader could observe. Only image/* uploads
 * go through this; `video/*` (the plan's other allowed kind) is stored as
 * uploaded, same as before — sharp doesn't handle video, and thumbnailing
 * it is out of this task's scope.
 * ---------------------------------------------------------------------- */

const THUMBNAIL_WIDTH_PX = 400;
const JPEG_QUALITY = 82;
const THUMBNAIL_JPEG_QUALITY = 80;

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
 * `thumbnailKey ?? storageKey` — every image row has a real `thumbnailKey`
 * as of `convertImageForStorage`, so this only ever falls back to
 * `storageKey` for a `video/*` row, which has none.
 */
export async function presignMediaRead(clinicId: string, mediaId: string, size: "thumbnail" | "full" = "thumbnail"): Promise<PresignMediaReadResult> {
  const media = await prisma.patientMedia.findUnique({ where: { id: mediaId }, select: { clinicId: true, storageKey: true, thumbnailKey: true } });
  if (!media || media.clinicId !== clinicId) throw new Error("Media not found");

  const key = size === "full" ? media.storageKey : (media.thumbnailKey ?? media.storageKey);
  const command = new GetObjectCommand({ Bucket: mediaBucket(), Key: key });
  const url = await getSignedUrl(s3Client, command, { expiresIn: READ_URL_EXPIRY_SECONDS });

  return { url, expiresAt: new Date(Date.now() + READ_URL_EXPIRY_SECONDS * 1000) };
}

interface ConvertedImage {
  storageKey: string;
  thumbnailKey: string;
  mimeType: string;
  bytes: number;
  width: number | null;
  height: number | null;
}

/**
 * Downloads the object the client's presigned PUT just landed, converts it
 * to a compressed JPEG plus a `THUMBNAIL_WIDTH_PX`-wide JPEG thumbnail, and
 * uploads both back to the same bucket. Returns the derived keys/metadata
 * for the caller to write onto the `PatientMedia` row — never touches the
 * row itself.
 *
 * When the derived "converted" key differs from `rawStorageKey` (true
 * whenever the raw upload wasn't already a `.jpg`), the raw original is
 * deleted once both converted objects are safely written — otherwise every
 * non-JPEG upload would leave three copies (raw + compressed + thumbnail)
 * in storage forever instead of the two the `PatientMedia` row actually
 * references. Best-effort only: a failed cleanup leaves an orphaned raw
 * object (wasted storage), not a correctness problem — nothing ever reads
 * `rawStorageKey` again once this returns.
 */
async function convertImageForStorage(rawStorageKey: string): Promise<ConvertedImage> {
  const bucket = mediaBucket();

  const raw = await s3Client.send(new GetObjectCommand({ Bucket: bucket, Key: rawStorageKey }));
  const bytes = await raw.Body?.transformToByteArray();
  if (!bytes) throw new Error("Uploaded file could not be read back from storage");
  const buffer = Buffer.from(bytes);

  const metadata = await sharp(buffer).metadata();
  const [optimized, thumbnail] = await Promise.all([
    sharp(buffer).jpeg({ quality: JPEG_QUALITY }).toBuffer(),
    sharp(buffer).resize({ width: THUMBNAIL_WIDTH_PX, withoutEnlargement: true }).jpeg({ quality: THUMBNAIL_JPEG_QUALITY }).toBuffer(),
  ]);

  const baseKey = rawStorageKey.replace(/\.[a-zA-Z0-9]+$/, "");
  const storageKey = `${baseKey}.jpg`;
  const thumbnailKey = `${baseKey}-thumb.jpg`;

  await Promise.all([
    s3Client.send(
      new PutObjectCommand({ Bucket: bucket, Key: storageKey, Body: optimized, ContentType: "image/jpeg", ServerSideEncryption: "AES256" }),
    ),
    s3Client.send(
      new PutObjectCommand({ Bucket: bucket, Key: thumbnailKey, Body: thumbnail, ContentType: "image/jpeg", ServerSideEncryption: "AES256" }),
    ),
  ]);

  if (storageKey !== rawStorageKey) {
    await s3Client.send(new DeleteObjectCommand({ Bucket: bucket, Key: rawStorageKey })).catch(() => {
      // See this function's own doc comment — best-effort only.
    });
  }

  return {
    storageKey,
    thumbnailKey,
    mimeType: "image/jpeg",
    bytes: optimized.length,
    width: metadata.width ?? null,
    height: metadata.height ?? null,
  };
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
 *
 * Every `image/*` upload is converted via `convertImageForStorage` before
 * the row is written, so the row is only ever visible already pointing at
 * the compressed JPEG + thumbnail — never a transient unconverted state. A
 * `video/*` upload (the plan's other allowed kind) skips conversion
 * entirely and is stored exactly as uploaded, same as before this task.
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

  const converted = input.mimeType.startsWith("image/") ? await convertImageForStorage(input.storageKey) : null;

  return prisma.patientMedia.create({
    data: {
      clinicId,
      patientId: input.patientId,
      planId: input.planId,
      kind: input.kind,
      view: input.view,
      storageKey: converted?.storageKey ?? input.storageKey,
      thumbnailKey: converted?.thumbnailKey ?? null,
      mimeType: converted?.mimeType ?? input.mimeType,
      bytes: converted?.bytes ?? input.bytes,
      width: converted?.width ?? null,
      height: converted?.height ?? null,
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
