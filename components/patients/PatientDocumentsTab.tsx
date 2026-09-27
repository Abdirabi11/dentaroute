"use client";

import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { presignDocumentUpload, presignDocumentRead, saveDocumentRecord, deleteDocument, type PatientDocumentDto } from "@/app/actions/documents";
import { ALLOWED_DOCUMENT_MIME_TYPES, DOCUMENT_KIND_VALUES } from "@/lib/validation/document-schema";

type DocumentKind = (typeof DOCUMENT_KIND_VALUES)[number];
type AllowedMimeType = (typeof ALLOWED_DOCUMENT_MIME_TYPES)[number];

const ACCEPT_ATTR = ALLOWED_DOCUMENT_MIME_TYPES.join(",");

function isAllowedMimeType(value: string): value is AllowedMimeType {
  return (ALLOWED_DOCUMENT_MIME_TYPES as readonly string[]).includes(value);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Task 3.1 (Phase 3 gap-closure) — Patient documents: passports, consent
 * forms, invoices. Same direct-to-storage upload flow `MediaUploadDropzone.tsx`
 * already established (presign -> client PUT straight to the bucket ->
 * persist the DB row, this server never receiving the file's bytes), plus
 * a list with a per-row presigned download link and delete — deliberately
 * one bundled component rather than splitting into a separate dropzone +
 * grid the way Media does: documents have no thumbnail to render, so
 * there's no second component's worth of concern to split out.
 */
export function PatientDocumentsTab({
  patientId,
  documents: allDocuments,
  onlyKind,
}: {
  patientId: string;
  documents: PatientDocumentDto[];
  /** Restrict the list and the upload to one kind (the lead page's Insurances tab). */
  onlyKind?: DocumentKind;
}) {
  const t = useTranslations("Patients");
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const documents = onlyKind ? allDocuments.filter((document) => document.kind === onlyKind) : allDocuments;
  const [kind, setKind] = useState<DocumentKind>(onlyKind ?? "OTHER");
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyDocumentId, setBusyDocumentId] = useState<string | null>(null);

  const documentKindOptions = DOCUMENT_KIND_VALUES.map((value) => ({ value, label: t(`documents.kindOptions.${value}`) }));
  // Same lookup-with-fallback shape `PatientMediaGrid.tsx`'s own
  // `mediaKindLabel` uses — `document.kind` is a plain `string` here
  // (`PatientDocumentDto`), not a literal union, so an unexpected future
  // kind still renders instead of throwing.
  const documentKindLabel: Record<string, string> = Object.fromEntries(
    DOCUMENT_KIND_VALUES.map((value) => [value, t(`documents.kindOptions.${value}`)]),
  );

  const uploadFile = async (file: File) => {
    setError(null);

    if (!isAllowedMimeType(file.type)) {
      setError(t("documents.unsupportedFileType"));
      return;
    }
    const mimeType = file.type;

    setIsUploading(true);
    try {
      const presigned = await presignDocumentUpload({ patientId, fileName: file.name, mimeType, bytes: file.size });
      if ("error" in presigned) {
        setError(presigned.error);
        return;
      }

      const putResponse = await fetch(presigned.data.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": mimeType },
        body: file,
      });
      if (!putResponse.ok) {
        setError(t("documents.uploadFailed"));
        return;
      }

      const saved = await saveDocumentRecord({
        patientId,
        storageKey: presigned.data.storageKey,
        fileName: file.name,
        bytes: file.size,
        kind,
      });
      if ("error" in saved) {
        setError(saved.error);
        return;
      }

      router.refresh();
    } finally {
      setIsUploading(false);
    }
  };

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    void uploadFile(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    handleFiles(e.dataTransfer.files);
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    handleFiles(e.target.files);
    e.target.value = "";
  };

  const handleDownload = (documentId: string) => {
    setError(null);
    setBusyDocumentId(documentId);
    void presignDocumentRead({ documentId }).then((result) => {
      setBusyDocumentId(null);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      window.open(result.data.url, "_blank", "noopener,noreferrer");
    });
  };

  const handleDelete = (document: PatientDocumentDto) => {
    const confirmed = window.confirm(t("documents.confirmDelete", { name: document.fileName }));
    if (!confirmed) return;

    setError(null);
    setBusyDocumentId(document.id);
    void deleteDocument({ documentId: document.id }).then((result) => {
      setBusyDocumentId(null);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-3xl bg-white p-6 shadow-card">
        <div className={onlyKind ? "hidden" : undefined}>
          <label htmlFor="documentKind" className="text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">
            {t("documents.kindLabel")}
          </label>
          <select
            id="documentKind"
            value={kind}
            onChange={(e) => setKind(e.target.value as DocumentKind)}
            disabled={isUploading}
            className="mt-1.5 w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25"
          >
            {documentKindOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ${
            isDragging ? "border-gold-400 bg-[#FBF4E4]" : "border-slate-300 hover:border-navy-800/40"
          }`}
        >
          <input ref={inputRef} type="file" accept={ACCEPT_ATTR} onChange={handleInputChange} disabled={isUploading} className="hidden" />
          <span className="text-sm font-bold text-navy-800">{isUploading ? t("documents.uploading") : t("documents.dropzoneLabel")}</span>
          <span className="text-xs text-slate-400">{t("documents.dropzoneHint")}</span>
        </div>

        {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
      </div>

      {documents.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <span className="text-sm font-semibold text-slate-500">{t("documents.emptyState")}</span>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {documents.map((document) => (
            <li key={document.id} className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-white px-6 py-4 shadow-card">
              <div className="flex flex-col">
                <span className="text-sm font-bold text-navy-800">{document.fileName}</span>
                <span className="text-xs text-slate-400">
                  {documentKindLabel[document.kind] ?? document.kind} · {formatBytes(document.bytes)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownload(document.id)}
                  disabled={busyDocumentId === document.id}
                  className="rounded-full border border-navy-800/20 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t("documents.downloadAction")}
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(document)}
                  disabled={busyDocumentId === document.id}
                  className="rounded-full border border-red-300 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t("documents.deleteAction")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
