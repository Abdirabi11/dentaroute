"use client";

import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { presignMediaUpload, savePatientMediaRecord } from "@/app/actions/media";
import { ALLOWED_MEDIA_MIME_TYPES } from "@/lib/validation/media-schema";

const MEDIA_KIND_OPTIONS = [
  { value: "PANORAMIC", label: "Panoramic X-ray" },
  { value: "CBCT", label: "CBCT scan" },
  { value: "PERIAPICAL", label: "Periapical X-ray" },
  { value: "INTRAORAL", label: "Intraoral photo" },
  { value: "PORTRAIT", label: "Portrait" },
  { value: "BEFORE_AFTER", label: "Before / after" },
  { value: "VIDEO", label: "Video" },
  { value: "OTHER", label: "Other" },
] as const;

type MediaKind = (typeof MEDIA_KIND_OPTIONS)[number]["value"];
type AllowedMimeType = (typeof ALLOWED_MEDIA_MIME_TYPES)[number];

const ACCEPT_ATTR = ALLOWED_MEDIA_MIME_TYPES.join(",");

function isAllowedMimeType(value: string): value is AllowedMimeType {
  return (ALLOWED_MEDIA_MIME_TYPES as readonly string[]).includes(value);
}

/**
 * Task 3.1e, Step 3 — the direct-to-storage upload flow, exactly as
 * specified: presign -> client PUT straight to the bucket -> persist the
 * DB row. This server never receives the file's bytes at any point (see
 * lib/services/media.ts's own architectural note on why `sharp` therefore
 * can't run here either).
 */
export function MediaUploadDropzone({ patientId }: { patientId: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<MediaKind>("OTHER");
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const uploadFile = async (file: File) => {
    setError(null);

    // Narrows `file.type` (a plain `string`, per the DOM `File` type) to
    // the literal union `presignMediaUploadSchema`/`savePatientMediaRecordSchema`
    // actually accept — checked here, client-side, so an unsupported file
    // never even reaches the presign call; the schemas themselves are the
    // real enforcement (a request crafted outside this UI still can't get
    // past them), this is just a faster, friendlier rejection.
    if (!isAllowedMimeType(file.type)) {
      setError("Unsupported file type.");
      return;
    }
    const mimeType = file.type;

    setIsUploading(true);
    try {
      const presigned = await presignMediaUpload({
        patientId,
        fileName: file.name,
        mimeType,
        bytes: file.size,
      });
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
        setError("Upload to storage failed. Please try again.");
        return;
      }

      const saved = await savePatientMediaRecord({
        patientId,
        storageKey: presigned.data.storageKey,
        mimeType,
        bytes: file.size,
        kind,
        view: undefined,
        caption: undefined,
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

  return (
    <div className="flex flex-col gap-3 rounded-3xl bg-white p-6 shadow-card">
      <div>
        <label htmlFor="mediaKind" className="text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">
          What kind of file is this?
        </label>
        <select
          id="mediaKind"
          value={kind}
          onChange={(e) => setKind(e.target.value as MediaKind)}
          disabled={isUploading}
          className="mt-1.5 w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25"
        >
          {MEDIA_KIND_OPTIONS.map((option) => (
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
        <span className="text-sm font-bold text-navy-800">{isUploading ? "Uploading…" : "Drop a file here, or click to browse"}</span>
        <span className="text-xs text-slate-400">X-rays, intraoral photos, portraits, video</span>
      </div>

      {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
    </div>
  );
}
