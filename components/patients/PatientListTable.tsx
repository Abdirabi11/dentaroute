"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import type { PatientListRowDto } from "@/app/actions/patients";

// min-w: narrow screens scroll the table sideways instead of squashing columns.
const ROW_COLS = "grid-cols-[1.3fr_1.3fr_100px_160px_100px] min-w-[820px]";

export interface PatientListTableProps {
  rows: PatientListRowDto[];
  total: number;
  page: number;
  perPage: number;
}

/** Red below the "needs completion" threshold (plan-phase3.md §3.1),
 * amber approaching it, green once a record is essentially whole — three
 * bands are enough signal for a list-row glance; the detail view (Task
 * 3.1d) is where the actual missing-field breakdown belongs. */
function completenessColor(score: number): string {
  if (score < 60) return "bg-red-500";
  if (score < 85) return "bg-amber-500";
  return "bg-emerald-500";
}

function CompletenessBadge({ score }: { score: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full rounded-full ${completenessColor(score)}`} style={{ width: `${score}%` }} />
      </div>
      <span className="text-xs font-bold tabular-nums text-slate-600">{score}%</span>
    </div>
  );
}

/**
 * Task 3.1c — the patient list table. Columns per the plan: Name, Contact
 * (email/phone), Country, Completeness, View. `View` links to
 * `/patients/[id]` — that route doesn't exist until Task 3.1d builds the
 * detail tabs, the same "linked before it's built" gap the plan's own
 * intro calls out for the pre-Phase-3 "View Patient Record" 404.
 */
export function PatientListTable({ rows, total, page, perPage }: PatientListTableProps) {
  const t = useTranslations("Patients");
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const hasPrev = page > 1;
  const hasNext = page < totalPages;

  const pageHref = (targetPage: number) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", String(targetPage));
    return `${pathname}?${params.toString()}`;
  };

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-4xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
        <span className="text-sm font-semibold text-slate-500">{t("table.emptyState")}</span>
      </div>
    );
  }

  return (
    <div>
      <div className="overflow-x-auto rounded-4xl bg-white shadow-card">
        <div className={`grid ${ROW_COLS} gap-4 border-b-2 border-navy-800 px-6 py-4 sm:px-8`}>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnName")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnContact")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnCountry")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnCompleteness")}</span>
          <span className="text-right text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">&nbsp;</span>
        </div>
        <ul>
          {rows.map((patient, i) => (
            <li
              key={patient.id}
              className={`grid ${ROW_COLS} items-center gap-4 px-6 py-4 sm:px-8 ${i % 2 === 1 ? "bg-[#FAFCFE]" : ""} ${
                i < rows.length - 1 ? "border-b border-slate-100" : ""
              }`}
            >
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-bold text-navy-800">
                  {`${patient.firstName} ${patient.lastName}`.trim() || t("detail.unnamedPatient")}
                </span>
                <span className="truncate text-xs text-slate-400">
                  {patient.importedFrom ? t("filters.imported") : t("filters.native")}
                </span>
              </div>

              <div className="flex min-w-0 flex-col">
                <span className="truncate text-[13px] font-semibold text-slate-600 tabular-nums">
                  {patient.phoneE164 || patient.phone || "—"}
                  {patient.phoneInvalid ? (
                    <span className="ml-1.5 text-[10px] font-bold uppercase text-red-500">{t("detail.invalidPhone")}</span>
                  ) : null}
                </span>
                <span className="truncate text-xs text-slate-400">{patient.email || "—"}</span>
              </div>

              <span className="truncate text-[13px] font-semibold text-slate-600">{patient.countryCode || "—"}</span>

              <CompletenessBadge score={patient.completeness} />

              <div className="text-right">
                <Link
                  href={`/patients/${patient.id}`}
                  className="rounded-full border border-navy-800/20 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50"
                >
                  {t("table.viewButton")}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <span className="text-xs font-semibold text-slate-400">{t("table.pagination", { page, totalPages, count: total })}</span>
        <div className="flex items-center gap-2">
          <Link
            href={pageHref(page - 1)}
            aria-disabled={!hasPrev}
            tabIndex={hasPrev ? undefined : -1}
            className={`rounded-full border px-4 py-2 text-[11px] font-bold uppercase tracking-[.1em] transition ${
              hasPrev ? "border-navy-800/20 text-navy-800 hover:bg-navy-50" : "pointer-events-none border-slate-100 text-slate-300"
            }`}
          >
            {t("table.previous")}
          </Link>
          <Link
            href={pageHref(page + 1)}
            aria-disabled={!hasNext}
            tabIndex={hasNext ? undefined : -1}
            className={`rounded-full border px-4 py-2 text-[11px] font-bold uppercase tracking-[.1em] transition ${
              hasNext ? "border-navy-800/20 text-navy-800 hover:bg-navy-50" : "pointer-events-none border-slate-100 text-slate-300"
            }`}
          >
            {t("table.next")}
          </Link>
        </div>
      </div>
    </div>
  );
}
