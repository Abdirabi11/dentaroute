import { z } from "zod";

/* -------------------------------------------------------------------------
 * Task 3.1 (Phase 3 gap-closure) — Patient documents. Kept as its own file,
 * same reasoning lib/validation/media-schema.ts already gives for staying
 * separate from lib/validation/crm.ts — a distinct, self-contained domain
 * with its own small vocabulary.
 * ---------------------------------------------------------------------- */

// Mirrors `PatientDocument.kind`'s own schema comment exactly
// ("PASSPORT | CONSENT | INVOICE | OTHER") — kept a plain `String` at the
// Prisma level (that model's own comment explains why: no upload UI
// existed yet to justify locking it into a real enum via a migration).
// This is that upload UI now, so this is where that vocabulary is actually
// enforced — the same "untyped at schema level, validated at the
// boundary" split `CatalogItem.visualType` already uses elsewhere.
// INSURANCE: policy documents, shown on the lead page's own Insurances tab.
export const DOCUMENT_KIND_VALUES = ["PASSPORT", "CONSENT", "INVOICE", "INSURANCE", "OTHER"] as const;

// PDFs (scanned passports/consent forms/invoices) plus a plain photo of a
// document taken on a phone — no video, no BMP; documents are read-only
// records, not clinical images `sharp` would ever need to convert.
export const ALLOWED_DOCUMENT_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;

export const MAX_DOCUMENT_UPLOAD_BYTES = 25 * 1024 * 1024;

export const presignDocumentUploadSchema = z.object({
  patientId: z.string().min(1),
  fileName: z.string().trim().min(1, "File name is required"),
  mimeType: z.enum(ALLOWED_DOCUMENT_MIME_TYPES),
  bytes: z.number().int().positive().max(MAX_DOCUMENT_UPLOAD_BYTES, "File is too large"),
});
export type PresignDocumentUploadInput = z.infer<typeof presignDocumentUploadSchema>;

export const presignDocumentReadSchema = z.object({ documentId: z.string().min(1) });

export const saveDocumentRecordSchema = z.object({
  patientId: z.string().min(1),
  // Set by `presignDocumentUpload`'s own return value — the client never
  // invents a key, it only ever echoes back the one it was told to PUT to.
  storageKey: z.string().min(1),
  fileName: z.string().trim().min(1),
  bytes: z.number().int().positive().max(MAX_DOCUMENT_UPLOAD_BYTES),
  kind: z.enum(DOCUMENT_KIND_VALUES),
});
export type SaveDocumentRecordInput = z.infer<typeof saveDocumentRecordSchema>;

export const listPatientDocumentsSchema = z.object({ patientId: z.string().min(1) });

export const deleteDocumentSchema = z.object({ documentId: z.string().min(1) });
