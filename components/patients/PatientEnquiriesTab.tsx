"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import type { PatientEnquiryDto } from "@/app/actions/patients";

/** A Lead's own outcome, read off its current stage's `kind` — there's no
 * separate "Outcome" column on `Lead` (see `Stage.kind`'s own
 * NEW/ACTIVE/WON/LOST/DISCARDED vocabulary, prisma/schema.prisma), so this
 * mirrors it directly rather than inventing a parallel field. */
function outcomeLabel(kind: string, t: ReturnType<typeof useTranslations>): string {
  switch (kind) {
    case "WON":
      return t("enquiries.outcomes.won");
    case "LOST":
      return t("enquiries.outcomes.lost");
    case "DISCARDED":
      return t("enquiries.outcomes.discarded");
    case "ACTIVE":
      return t("enquiries.outcomes.inProgress");
    default:
      return t("enquiries.outcomes.new");
  }
}

function outcomeColor(kind: string): string {
  switch (kind) {
    case "WON":
      return "text-emerald-600";
    case "LOST":
    case "DISCARDED":
      return "text-red-500";
    default:
      return "text-slate-500";
  }
}

/**
 * Task 3.1d, Tab 2 — every `Lead` ever linked to this patient. Plan-
 * phase3.md §3.1 calls this "the tab that earns the module": a coordinator
 * about to quote wants to know this is the third time someone has asked.
 */
export function PatientEnquiriesTab({ enquiries }: { enquiries: PatientEnquiryDto[] }) {
  const format = useFormatter();
  const t = useTranslations("Patients");

  if (enquiries.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
        <span className="text-sm font-semibold text-slate-500">{t("enquiries.emptyState")}</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 rounded-3xl bg-white p-6 shadow-card">
      <span className="text-sm font-semibold text-slate-500">{t("enquiries.countLabel", { count: enquiries.length })}</span>
      <ul className="flex flex-col gap-2">
        {enquiries.map((enquiry) => (
          <li key={enquiry.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 px-4 py-3">
            <div className="flex flex-col">
              <span className="text-xs text-slate-400 tabular-nums">{format.dateTime(new Date(enquiry.createdAt), { dateStyle: "medium" })}</span>
              <span className="flex items-center gap-1.5 text-sm font-bold text-navy-800">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: enquiry.stage.color }} />
                {enquiry.stage.name}
              </span>
            </div>
            <div className="flex flex-col text-right">
              <span className="text-xs text-slate-400">{enquiry.source.name}</span>
              <span className="text-xs font-semibold text-slate-600">
                {enquiry.assignedTo?.name || enquiry.assignedTo?.email || t("enquiries.unassigned")}
              </span>
            </div>
            <span className={`text-xs font-bold uppercase tracking-[.08em] ${outcomeColor(enquiry.stage.kind)}`}>
              {outcomeLabel(enquiry.stage.kind, t)}
            </span>
            <Link
              href={`/leads/${enquiry.id}`}
              className="rounded-full border border-navy-800/20 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50"
            >
              {t("enquiries.viewButton")}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
