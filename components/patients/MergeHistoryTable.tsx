"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { PatientMergeListRowDto } from "@/app/actions/duplicates";
import { RevertMergeButton } from "./RevertMergeButton";

// min-w: narrow screens scroll the table sideways instead of squashing columns.
const ROW_COLS = "grid-cols-[1.2fr_1.2fr_1fr_140px_150px] min-w-[860px]";

/** Task 3.2d, Step 1 — merge history. A plain client component (not a
 * Server Component) purely so `useFormatter` can render `createdAt`/
 * `revertedAt` in the clinic's own locale — same reasoning
 * components/leads/LeadListTable.tsx's own date columns already have. */
export function MergeHistoryTable({ merges }: { merges: PatientMergeListRowDto[] }) {
  const format = useFormatter();
  const t = useTranslations("Patients");

  if (merges.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-4xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
        <span className="text-sm font-semibold text-slate-500">{t("merges.emptyState")}</span>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-4xl bg-white shadow-card">
      <div className={`grid ${ROW_COLS} gap-4 border-b-2 border-navy-800 px-6 py-4 sm:px-8`}>
        <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("merges.columnSurvivor")}</span>
        <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("merges.columnMerged")}</span>
        <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("merges.columnPerformedBy")}</span>
        <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("merges.columnDate")}</span>
        <span className="text-right text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">&nbsp;</span>
      </div>
      <ul>
        {merges.map((merge, i) => (
          <li
            key={merge.id}
            className={`grid ${ROW_COLS} items-center gap-4 px-6 py-4 sm:px-8 ${i % 2 === 1 ? "bg-[#FAFCFE]" : ""} ${
              i < merges.length - 1 ? "border-b border-slate-100" : ""
            }`}
          >
            <span className="truncate text-sm font-bold text-navy-800">{merge.survivorName}</span>
            <span className="truncate text-sm text-slate-600">{merge.mergedName}</span>
            <span className="truncate text-sm text-slate-600">{merge.performedByName}</span>
            <span className="text-xs text-slate-400 tabular-nums">{format.dateTime(new Date(merge.createdAt), { dateStyle: "medium" })}</span>
            <div className="flex justify-end">
              {merge.revertedAt ? (
                <span className="text-right text-xs font-semibold text-slate-400">
                  {merge.revertedByName
                    ? t("merges.revertedBy", {
                        date: format.dateTime(new Date(merge.revertedAt), { dateStyle: "medium" }),
                        name: merge.revertedByName,
                      })
                    : t("merges.revertedOn", { date: format.dateTime(new Date(merge.revertedAt), { dateStyle: "medium" }) })}
                </span>
              ) : (
                <RevertMergeButton mergeId={merge.id} blocked={merge.revertBlocked} />
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
