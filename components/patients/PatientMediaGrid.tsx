"use client";

import { useTranslations } from "next-intl";
import type { PatientMediaDto } from "@/app/actions/media";
import { SecureImage } from "./SecureImage";

const MEDIA_KIND_VALUES = ["PANORAMIC", "CBCT", "PERIAPICAL", "INTRAORAL", "PORTRAIT", "BEFORE_AFTER", "VIDEO", "OTHER"] as const;

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Task 3.1e, Step 3 — grid by kind, thumbnails only, matching plan-
 * phase3.md §3.1's media delivery rules. Each cell is a `SecureImage`
 * (its own presign call, minted per mount) — no full-resolution file is
 * ever fetched just to render this grid, video included (rendered as a
 * plain frame-less `<img>` against the same presigned URL until the
 * deferred sharp worker produces a real poster-frame thumbnail — see
 * lib/services/media.ts's own architectural note).
 */
export function PatientMediaGrid({ media }: { media: PatientMediaDto[] }) {
  const t = useTranslations("Patients");

  // Same lookup-with-fallback shape as OperationsListTable.tsx's own
  // `statusLabel`/`flightDirectionLabel` — built from literal `t(...)`
  // calls (not a dynamic template on `item.kind`, which is a plain
  // `string` on `PatientMediaDto`, not a literal union) so an unexpected
  // future kind still renders (as its raw, underscore-stripped value)
  // instead of throwing.
  const mediaKindLabel: Record<string, string> = Object.fromEntries(
    MEDIA_KIND_VALUES.map((value) => [value, t(`media.kindOptions.${value}`)]),
  );

  if (media.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
        <span className="text-sm font-semibold text-slate-500">{t("media.emptyState")}</span>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
      {media.map((item) => (
        <div key={item.id} className="flex flex-col gap-1.5 overflow-hidden rounded-2xl bg-white shadow-card">
          <SecureImage mediaId={item.id} alt={item.caption ?? item.kind} className="aspect-square w-full object-cover" />
          <div className="px-3 pb-3">
            <span className="block text-xs font-bold text-navy-800">{mediaKindLabel[item.kind] ?? item.kind.replaceAll("_", " ")}</span>
            <span className="block text-[11px] text-slate-400">
              {formatBytes(item.bytes)}
              {item.view ? ` · ${item.view}` : ""}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}
