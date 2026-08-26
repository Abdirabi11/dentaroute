"use client";

import { useRef, useState } from "react";
import { useOfferStore } from "@/lib/store/offer-store";

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read file"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

export function PatientRecords() {
  const media = useOfferStore((s) => s.media);
  const addMedia = useOfferStore((s) => s.addMedia);
  const removeMedia = useOfferStore((s) => s.removeMedia);

  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = async (files: FileList | null) => {
    if (!files) return;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith("image/")) continue;
      try {
        const dataUrl = await readAsDataUrl(file);
        addMedia({ kind: "PHOTO", caption: file.name, dataUrl });
      } catch {
        // Skip files the browser couldn't read rather than failing the batch.
      }
    }
  };

  return (
    <section className="rounded-4xl bg-white p-6 shadow-card sm:p-11">
      <div className="mb-6 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Diagnostics</span>
        <h2 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">Patient Records &amp; X-Rays</h2>
        <p className="m-0 max-w-[52ch] text-sm text-slate-500 [text-wrap:pretty]">
          Upload panoramic X-rays, CBCT scans and intraoral photographs — they&apos;re included in the
          exported offer.
        </p>
      </div>

      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          void handleFiles(e.dataTransfer.files);
        }}
        className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed px-6 py-10 text-center transition ${
          isDragging ? "border-gold-400 bg-[#FFF8EA]" : "border-slate-300 bg-[#FBFCFE] hover:border-navy-400"
        }`}
      >
        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#0B1F3A" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 16V4M12 4 7 9M12 4l5 5" />
          <path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
        </svg>
        <p className="m-0 text-sm font-semibold text-navy-800">Drop images here, or click to browse</p>
        <p className="m-0 text-xs text-slate-400">JPG, PNG — X-rays, CBCT, panoramic and intraoral photos</p>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {media.length > 0 ? (
        <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {media.map((item) => (
            <div
              key={item.id}
              className="group relative aspect-[4/3] overflow-hidden rounded-3xl bg-slate-100 shadow-xl transition-shadow duration-300 hover:shadow-2xl"
            >
              {/* User-supplied local images — a plain <img> keeps this independent of next/image's remote-source config. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.dataUrl} alt={item.caption ?? "Patient record"} className="h-full w-full object-cover" />
              <button
                type="button"
                onClick={() => removeMedia(item.id)}
                className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-navy-900/70 text-base font-bold text-white opacity-0 transition group-hover:opacity-100"
                aria-label={`Remove ${item.caption ?? "image"}`}
              >
                ×
              </button>
              {item.caption ? (
                <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/75 to-transparent px-4 py-3 text-sm font-medium text-white">
                  {item.caption}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
