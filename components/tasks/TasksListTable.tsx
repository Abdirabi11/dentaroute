"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { clinicFormatter } from "@/lib/datetime";
import { updateTaskStatus, type TaskListRowDto } from "@/app/actions/tasks";

// min-w: narrow screens scroll the table sideways instead of squashing columns.
const ROW_COLS = "grid-cols-[100px_1.4fr_1.1fr_1fr_130px_120px] min-w-[900px]";

// `task.type` is a plain `string` on `TaskListRowDto` (app/actions/tasks.ts),
// not a literal union, so `t(\`types.${task.type}\`)` can't be checked
// against `messages/en.json` at compile time — this `includes` guard
// narrows it to the known literal set first, matching every other
// lookup-with-fallback in this i18n pass (e.g. OperationsListTable.tsx's
// own `statusLabel`).
const TASK_TYPE_VALUES = ["GENERIC", "CALL", "WHATSAPP", "EMAIL", "MEETING"] as const;
type TaskTypeValue = (typeof TASK_TYPE_VALUES)[number];

export interface TasksListTableProps {
  rows: TaskListRowDto[];
  total: number;
  page: number;
  perPage: number;
  clinicTimezone: string;
}

export function TasksListTable({ rows, total, page, perPage, clinicTimezone }: TasksListTableProps) {
  const t = useTranslations("Tasks");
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
        <span className="text-sm font-semibold text-slate-500">{t("table.emptyState")}</span>
      </div>
    );
  }

  return (
    <div>
      <div className="overflow-x-auto rounded-4xl bg-white shadow-card">
        <div className={`grid ${ROW_COLS} gap-4 border-b-2 border-navy-800 px-6 py-4 sm:px-8`}>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnType")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnTitle")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnLead")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnAssignee")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnDue")}</span>
          <span className="text-right text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnStatus")}</span>
        </div>
        <ul>
          {rows.map((task, i) => (
            <TaskRow key={task.id} task={task} formatter={formatter} isAlt={i % 2 === 1} isLast={i === rows.length - 1} />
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

function TaskRow({
  task,
  formatter,
  isAlt,
  isLast,
}: {
  task: TaskListRowDto;
  formatter: Intl.DateTimeFormat;
  isAlt: boolean;
  isLast: boolean;
}) {
  const t = useTranslations("Tasks");
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const handleComplete = () => {
    setError(null);
    startTransition(async () => {
      const result = await updateTaskStatus({ id: task.id, status: "DONE" });
      if ("error" in result) setError(result.error);
    });
  };

  const isResolved = task.status !== "OPEN";

  return (
    <li
      className={`grid ${ROW_COLS} items-center gap-4 px-6 py-4 sm:px-8 ${isAlt ? "bg-[#FAFCFE]" : ""} ${
        !isLast ? "border-b border-slate-100" : ""
      }`}
    >
      <span className="w-fit rounded-full bg-navy-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[.08em] text-navy-800">
        {TASK_TYPE_VALUES.includes(task.type as TaskTypeValue) ? t(`types.${task.type as TaskTypeValue}`) : task.type}
      </span>

      <span className={`truncate text-sm font-semibold ${isResolved ? "text-slate-400 line-through" : "text-navy-800"}`}>{task.title}</span>

      {task.lead ? (
        <Link href={`/leads/${task.lead.id}`} className="truncate text-sm font-semibold text-navy-800 transition hover:text-[#1B4A93] hover:underline">
          {task.lead.fullName || task.lead.phoneRaw}
        </Link>
      ) : (
        <span className="text-sm text-slate-400">—</span>
      )}

      <span className="truncate text-sm text-slate-600">{task.assignedTo?.name || task.assignedTo?.email || t("table.unassigned")}</span>

      <span className="text-xs font-semibold text-slate-500 tabular-nums">{formatter.format(new Date(task.dueAt))}</span>

      <span className="flex flex-col items-end gap-1">
        {task.status === "OPEN" ? (
          <button
            type="button"
            onClick={handleComplete}
            disabled={isPending}
            className="rounded-full border border-navy-800/20 bg-white px-3 py-1 text-[11px] font-bold uppercase tracking-[.08em] text-navy-800 shadow-sm transition hover:bg-navy-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isPending ? t("table.savingButton") : t("table.markDoneButton")}
          </button>
        ) : (
          <span className={`text-[11px] font-bold uppercase ${task.status === "DONE" ? "text-emerald-600" : "text-slate-400"}`}>
            {task.status === "DONE" ? t("status.DONE") : t("status.CANCELLED")}
          </span>
        )}
        {error ? <span className="text-[10px] font-medium text-red-600">{error}</span> : null}
      </span>
    </li>
  );
}
