"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useLocale } from "next-intl";
import { clinicFormatter } from "@/lib/datetime";
import type { LeadListRowDto } from "@/app/actions/leads";

const ROW_COLS = "grid-cols-[1.3fr_1.2fr_1.2fr_120px_150px]";

export interface LeadListTableProps {
  rows: LeadListRowDto[];
  total: number;
  page: number;
  perPage: number;
  clinicTimezone: string;
}

/**
 * Stacked-column density (Task 9 Step 4): Name+Country, Phone+Email,
 * Source+Agent each share one grid column as a two-line stack, so the row
 * carries more information without adding more columns than fit
 * comfortably at this width.
 */
export function LeadListTable({ rows, total, page, perPage, clinicTimezone }: LeadListTableProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const locale = useLocale();
  const formatter = clinicFormatter({ timezone: clinicTimezone }, locale);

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
        <span className="text-sm font-semibold text-slate-500">No leads match these filters</span>
      </div>
    );
  }

  return (
    <div>
      <div className="overflow-hidden rounded-4xl bg-white shadow-card">
        <div className={`grid ${ROW_COLS} gap-4 border-b-2 border-navy-800 px-6 py-4 sm:px-8`}>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Name</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Contact</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Source / Agent</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Stage</span>
          <span className="text-right text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Activity</span>
        </div>
        <ul>
          {rows.map((lead, i) => (
            <li
              key={lead.id}
              className={`grid ${ROW_COLS} items-center gap-4 px-6 py-4 sm:px-8 ${i % 2 === 1 ? "bg-[#FAFCFE]" : ""} ${
                i < rows.length - 1 ? "border-b border-slate-100" : ""
              }`}
            >
              <Link href={`/leads/${lead.id}`} className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-bold text-navy-800 transition hover:text-[#1B4A93] hover:underline">
                  {lead.fullName || "Unnamed lead"}
                </span>
                <span className="truncate text-xs text-slate-400">{lead.country || "—"}</span>
              </Link>

              <div className="flex min-w-0 flex-col">
                <span className="truncate text-[13px] font-semibold text-slate-600 tabular-nums">
                  {lead.phoneRaw}
                  {lead.phoneInvalid ? <span className="ml-1.5 text-[10px] font-bold uppercase text-red-500">Invalid</span> : null}
                </span>
                <span className="truncate text-xs text-slate-400">{lead.email || "—"}</span>
              </div>

              <div className="flex min-w-0 flex-col">
                <span className="truncate text-[13px] font-semibold text-slate-600">{lead.source.name}</span>
                <span className="truncate text-xs text-slate-400">{lead.assignedTo?.name || lead.assignedTo?.email || "Unassigned"}</span>
              </div>

              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: lead.stage.color }} />
                <span className="truncate text-[13px] font-semibold text-slate-600">{lead.stage.name}</span>
              </span>

              <div className="flex flex-col items-end text-right">
                <span className="text-xs font-semibold text-slate-500 tabular-nums">
                  {lead.lastActivityAt ? formatter.format(new Date(lead.lastActivityAt)) : "Never contacted"}
                </span>
                <span className="text-[11px] text-slate-400 tabular-nums">Created {formatter.format(new Date(lead.createdAt))}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <span className="text-xs font-semibold text-slate-400">
          Page {page} of {totalPages} · {total} lead{total === 1 ? "" : "s"}
        </span>
        <div className="flex items-center gap-2">
          <Link
            href={pageHref(page - 1)}
            aria-disabled={!hasPrev}
            tabIndex={hasPrev ? undefined : -1}
            className={`rounded-full border px-4 py-2 text-[11px] font-bold uppercase tracking-[.1em] transition ${
              hasPrev ? "border-navy-800/20 text-navy-800 hover:bg-navy-50" : "pointer-events-none border-slate-100 text-slate-300"
            }`}
          >
            ← Previous
          </Link>
          <Link
            href={pageHref(page + 1)}
            aria-disabled={!hasNext}
            tabIndex={hasNext ? undefined : -1}
            className={`rounded-full border px-4 py-2 text-[11px] font-bold uppercase tracking-[.1em] transition ${
              hasNext ? "border-navy-800/20 text-navy-800 hover:bg-navy-50" : "pointer-events-none border-slate-100 text-slate-300"
            }`}
          >
            Next →
          </Link>
        </div>
      </div>
    </div>
  );
}
