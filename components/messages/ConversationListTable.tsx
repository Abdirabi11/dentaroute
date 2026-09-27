"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import type { ConversationListRowDto } from "@/app/actions/messages";

// min-w: narrow screens scroll the table sideways instead of squashing columns.
const ROW_COLS = "grid-cols-[1.2fr_1.2fr_1fr_100px_120px] min-w-[760px]";

export interface ConversationListTableProps {
  rows: ConversationListRowDto[];
  total: number;
  page: number;
  perPage: number;
}

/** Task 3.4c, Step 2.1 — the admin global conversation list. Same
 * paginated-table shape `LeadListTable.tsx` already establishes
 * (page/perPage/total, `?page=` navigation via plain `<Link>`s). */
export function ConversationListTable({ rows, total, page, perPage }: ConversationListTableProps) {
  const t = useTranslations("MessagesAdmin.list");
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const format = useFormatter();

  function matchBadge(row: ConversationListRowDto): { label: string; className: string } {
    if (row.patientId) return { label: t("matchPatient"), className: "border-emerald-200 bg-emerald-50 text-emerald-700" };
    if (row.leadId) return { label: t("matchLead"), className: "border-gold-400/60 bg-[#FBF4E4] text-[#7A5A1E]" };
    return { label: t("matchUnmatched"), className: "border-slate-200 bg-slate-50 text-slate-500" };
  }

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
        <span className="text-sm font-semibold text-slate-500">{t("noMatch")}</span>
      </div>
    );
  }

  return (
    <div>
      <div className="overflow-x-auto rounded-4xl bg-white shadow-card">
        <div className={`grid ${ROW_COLS} gap-4 border-b-2 border-navy-800 px-6 py-4 sm:px-8`}>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("contact")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("assignedAgent")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("lastMessage")}</span>
          <span className="text-right text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("messages")}</span>
          <span className="text-right text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("match")}</span>
        </div>
        <ul>
          {rows.map((row, i) => {
            const badge = matchBadge(row);
            return (
              <li
                key={row.id}
                className={`grid ${ROW_COLS} items-center gap-4 px-6 py-4 sm:px-8 ${i % 2 === 1 ? "bg-[#FAFCFE]" : ""} ${
                  i < rows.length - 1 ? "border-b border-slate-100" : ""
                }`}
              >
                <Link href={`/admin/messages/conversations/${row.id}`} className="min-w-0">
                  <span className="truncate text-sm font-bold text-navy-800 tabular-nums transition hover:text-[#1B4A93] hover:underline">
                    {row.contactPhone}
                  </span>
                </Link>
                <span className="truncate text-[13px] font-semibold text-slate-600">
                  {row.agent ? row.agent.name || row.agent.email : t("unassigned")}
                </span>
                <span className="text-xs font-semibold text-slate-500 tabular-nums">
                  {row.lastMessageAt ? format.dateTime(new Date(row.lastMessageAt), { dateStyle: "medium", timeStyle: "short" }) : "—"}
                </span>
                <span className="text-right text-sm font-bold text-navy-800 tabular-nums">{row.messageCount}</span>
                <span className="flex justify-end">
                  <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.08em] ${badge.className}`}>
                    {badge.label}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <span className="text-xs font-semibold text-slate-400">{t("pagination", { page, totalPages, count: total })}</span>
        <div className="flex items-center gap-2">
          <Link
            href={pageHref(page - 1)}
            aria-disabled={!hasPrev}
            tabIndex={hasPrev ? undefined : -1}
            className={`rounded-full border px-4 py-2 text-[11px] font-bold uppercase tracking-[.1em] transition ${
              hasPrev ? "border-navy-800/20 text-navy-800 hover:bg-navy-50" : "pointer-events-none border-slate-100 text-slate-300"
            }`}
          >
            {t("previous")}
          </Link>
          <Link
            href={pageHref(page + 1)}
            aria-disabled={!hasNext}
            tabIndex={hasNext ? undefined : -1}
            className={`rounded-full border px-4 py-2 text-[11px] font-bold uppercase tracking-[.1em] transition ${
              hasNext ? "border-navy-800/20 text-navy-800 hover:bg-navy-50" : "pointer-events-none border-slate-100 text-slate-300"
            }`}
          >
            {t("next")}
          </Link>
        </div>
      </div>
    </div>
  );
}
