import { z } from "zod";

/* -------------------------------------------------------------------------
 * Task 3.1e — Patient media. Kept as its own file (not folded into
 * lib/validation/crm.ts) since Media is a distinct domain (uploads,
 * presigned storage) with its own small vocabulary — same reasoning
 * lib/validation/patient-schema.ts (the Offer Builder's own, unrelated
 * schema file) already established for keeping a domain self-contained.
 * ---------------------------------------------------------------------- */

// Mirrors prisma/schema.prisma's `MediaKind` enum exactly — kept as an
// inline literal list rather than imported from `@prisma/client`, same
// convention every schema in lib/validation/crm.ts already follows.
const MEDIA_KIND_VALUES = ["PANORAMIC", "CBCT", "PERIAPICAL", "INTRAORAL", "PORTRAIT", "BEFORE_AFTER", "VIDEO", "OTHER"] as const;

// What the clinic actually captures per plan-phase3.md §3.1: X-rays
// (BMP/PNG converted to JPEG on the deferred sharp pipeline — see
// lib/services/media.ts's own architectural note), intraoral photos, and
// short videos. No PDF/DICOM here — `PatientDocument` (Task 3.1a) is the
// separate model for passports/consent/invoices.
export const ALLOWED_MEDIA_MIME_TYPES = ["image/jpeg", "image/png", "image/bmp", "image/webp", "video/mp4", "video/quicktime"] as const;

// The plan's own acceptance criterion example is a 12 MB BMP X-ray; 25 MB
// leaves headroom for a short intraoral video without opening the door to
// an arbitrarily large upload landing directly in the bucket unchecked.
export const MAX_MEDIA_UPLOAD_BYTES = 25 * 1024 * 1024;

export const presignMediaUploadSchema = z.object({
  patientId: z.string().min(1),
  fileName: z.string().trim().min(1, "File name is required"),
  mimeType: z.enum(ALLOWED_MEDIA_MIME_TYPES),
  bytes: z.number().int().positive().max(MAX_MEDIA_UPLOAD_BYTES, "File is too large"),
});
export type PresignMediaUploadInput = z.infer<typeof presignMediaUploadSchema>;

export const presignMediaReadSchema = z.object({
  mediaId: z.string().min(1),
  // "full" = the original upload (the doctor's X-ray viewer); default is the
  // small thumbnail every grid uses.
  size: z.enum(["thumbnail", "full"]).optional(),
});

const optionalTrimmedText = () =>
  z
    .string()
    .optional()
    .transform((value) => {
      const trimmed = value?.trim();
      return trimmed ? trimmed : undefined;
    });

export const savePatientMediaRecordSchema = z.object({
  patientId: z.string().min(1),
  // Set by `presignMediaUpload`'s own return value — the client never
  // invents a key, it only ever echoes back the one it was told to PUT to.
  storageKey: z.string().min(1),
  mimeType: z.enum(ALLOWED_MEDIA_MIME_TYPES),
  bytes: z.number().int().positive().max(MAX_MEDIA_UPLOAD_BYTES),
  kind: z.enum(MEDIA_KIND_VALUES),
  view: optionalTrimmedText(),
  planId: z.string().min(1).optional(),
  caption: optionalTrimmedText(),
});
export type SavePatientMediaRecordInput = z.infer<typeof savePatientMediaRecordSchema>;

export const listPatientMediaSchema = z.object({ patientId: z.string().min(1) });
