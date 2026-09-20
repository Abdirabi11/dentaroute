"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { clinicFormatter } from "@/lib/datetime";
import type { NeedsAttentionQueuesDto, TaskAttentionBucketDto } from "@/app/actions/leads";

const DAY_MS = 24 * 60 * 60 * 1000;
const UPCOMING_OPERATION_WINDOW_DAYS = 14;

function isoDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

type LeadBucketKey = "neverContacted" | "goingCold" | "awaitingDecision" | "upcomingOperations" | "needsCleanup";

interface BucketConfig {
  key: LeadBucketKey;
  title: string;
  description: string;
  emptyMessage: string;
  dateField: "lastActivityAt" | "createdAt" | "operationDate";
  dateLabel: string;
  /** Query string (no leading `?`/`&`) that reproduces this bucket's
   * *entire* matching set in the "All Leads" tab — matches
   * `lib/services/leads.ts`'s own `LeadFilters`/`listLeadsSearchParamsSchema`
   * additions for exactly this purpose, not an approximation. Computed at
   * render time (not a static string) since `upcomingOperations` needs
   * "today"/"today + 14 days".
   */
  buildViewAllQuery: () => string;
}

/** Phase 2 Task 16 — the two Task-based buckets, kept as their own small
 * config list (not folded into `BUCKETS` above) since they preview a
 * *task* (title + due date + which lead it belongs to), not a lead
 * directly — same reasoning `TaskAttentionPreviewRowDto`'s own doc comment
 * gives for not reusing `NeedsAttentionPreviewRowDto`. */
interface TaskBucketConfig {
  key: "tasksDueToday" | "tasksOverdue";
  title: string;
  description: string;
  emptyMessage: string;
  dateLabel: string;
  /** Reproduces this bucket's entire matching set on `/tasks`, same
   * "View All" contract as `BucketConfig.buildViewAllQuery` above. */
  viewAllQuery: string;
}

/**
 * `BUCKETS`/`TASK_BUCKETS` moved from module scope into the component body
 * below (were `const` arrays outside the function) — `useTranslations` is a
 * hook, only callable from inside a component, so anything built from `t(...)`
 * has to live there too. Same refactor `components/definitions/*Table.tsx`
 * already went through for the Definitions i18n pass.
 */
export function NeedsAttentionBoard({ queues, clinicTimezone }: { queues: NeedsAttentionQueuesDto; clinicTimezone: string }) {
  const locale = useLocale();
  const t = useTranslations("Leads");
  const formatter = clinicFormatter({ timezone: clinicTimezone }, locale);
  const priority = queues.priorityLeads;

  const BUCKETS: BucketConfig[] = [
    {
      key: "neverContacted",
      title: t("buckets.neverContacted.title"),
      description: t("buckets.neverContacted.description"),
      emptyMessage: t("buckets.neverContacted.emptyMessage"),
      dateField: "createdAt",
      dateLabel: t("buckets.neverContacted.dateLabel"),
      buildViewAllQuery: () => "neverContacted=true",
    },
    {
      key: "goingCold",
      title: t("buckets.goingCold.title"),
      description: t("buckets.goingCold.description"),
      emptyMessage: t("buckets.goingCold.emptyMessage"),
      dateField: "lastActivityAt",
      dateLabel: t("buckets.goingCold.dateLabel"),
      buildViewAllQuery: () => "goingCold=true",
    },
    {
      key: "awaitingDecision",
      title: t("buckets.awaitingDecision.title"),
      description: t("buckets.awaitingDecision.description"),
      emptyMessage: t("buckets.awaitingDecision.emptyMessage"),
      dateField: "lastActivityAt",
      dateLabel: t("buckets.awaitingDecision.dateLabel"),
      buildViewAllQuery: () => "awaitingDecision=true",
    },
    {
      key: "upcomingOperations",
      title: t("buckets.upcomingOperations.title"),
      description: t("buckets.upcomingOperations.description"),
      emptyMessage: t("buckets.upcomingOperations.emptyMessage"),
      dateField: "operationDate",
      dateLabel: t("buckets.upcomingOperations.dateLabel"),
      buildViewAllQuery: () => {
        const now = new Date();
        const end = new Date(now.getTime() + UPCOMING_OPERATION_WINDOW_DAYS * DAY_MS);
        return `opDateFrom=${isoDateOnly(now)}&opDateTo=${isoDateOnly(end)}`;
      },
    },
    {
      key: "needsCleanup",
      title: t("buckets.needsCleanup.title"),
      description: t("buckets.needsCleanup.description"),
      emptyMessage: t("buckets.needsCleanup.emptyMessage"),
      dateField: "createdAt",
      dateLabel: t("buckets.needsCleanup.dateLabel"),
      buildViewAllQuery: () => "needsCleanup=true",
    },
  ];

  const TASK_BUCKETS: TaskBucketConfig[] = [
    {
      key: "tasksDueToday",
      title: t("taskBuckets.tasksDueToday.title"),
      description: t("taskBuckets.tasksDueToday.description"),
      emptyMessage: t("taskBuckets.tasksDueToday.emptyMessage"),
      dateLabel: t("taskBuckets.tasksDueToday.dateLabel"),
      viewAllQuery: "dueToday=true",
    },
    {
      key: "tasksOverdue",
      title: t("taskBuckets.tasksOverdue.title"),
      description: t("taskBuckets.tasksOverdue.description"),
      emptyMessage: t("taskBuckets.tasksOverdue.emptyMessage"),
      dateLabel: t("taskBuckets.tasksOverdue.dateLabel"),
      viewAllQuery: "overdue=true",
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      {/* Task 3.3d — rendered outside/above the regular grid (not just another `BUCKETS` entry) so it reads as genuinely
          more urgent than the other five — an ad lead that's both urgent and X-ray-ready is a same-day-quote
          opportunity, not just another follow-up. */}
      <div className="flex flex-col gap-3 rounded-3xl border-2 border-red-300 bg-red-50 p-5 shadow-card">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-[.1em] text-white">
                {t("priority.badge")}
              </span>
              <h2 className="m-0 text-base font-extrabold text-red-800">{t("priority.title")}</h2>
            </div>
            <p className="m-0 mt-0.5 text-xs text-red-700/80">{t("priority.description")}</p>
          </div>
          <span className="shrink-0 rounded-full bg-red-600 px-3 py-1 text-sm font-extrabold text-white tabular-nums">{priority.count}</span>
        </div>

        {priority.preview.length === 0 ? (
          <p className="text-sm text-red-700/70">{t("priority.emptyMessage")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {priority.preview.map((row) => (
              <li key={row.id}>
                <Link
                  href={`/leads/${row.id}`}
                  className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-white px-3 py-2 transition hover:border-red-400"
                >
                  <span className="truncate text-sm font-semibold text-navy-800">{row.fullName || row.phoneRaw}</span>
                  <span title={t("priority.dateLabel")} className="shrink-0 text-xs text-slate-400 tabular-nums">
                    {formatter.format(new Date(row.createdAt))}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}

        {priority.count > 0 ? (
          <Link
            href="/leads?view=all&priorityLeads=true"
            className="mt-1 w-fit text-xs font-bold uppercase tracking-[.1em] text-red-700 underline transition hover:text-red-900"
          >
            {t("viewAllLink", { count: priority.count })}
          </Link>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {BUCKETS.map((bucket) => {
          const data = queues[bucket.key];

          return (
            <div key={bucket.key} className="flex flex-col gap-3 rounded-3xl bg-white p-5 shadow-card">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="m-0 text-base font-extrabold text-navy-800">{bucket.title}</h2>
                  <p className="m-0 mt-0.5 text-xs text-slate-400">{bucket.description}</p>
                </div>
                <span className="shrink-0 rounded-full bg-navy-800 px-3 py-1 text-sm font-extrabold text-white tabular-nums">{data.count}</span>
              </div>

              {data.preview.length === 0 ? (
                <p className="text-sm text-slate-400">{bucket.emptyMessage}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {data.preview.map((row) => {
                    const dateValue = row[bucket.dateField];
                    return (
                      <li key={row.id}>
                        <Link
                          href={`/leads/${row.id}`}
                          className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 px-3 py-2 transition hover:border-navy-800/20 hover:bg-navy-50"
                        >
                          <span className="truncate text-sm font-semibold text-navy-800">{row.fullName || row.phoneRaw}</span>
                          <span title={bucket.dateLabel} className="shrink-0 text-xs text-slate-400 tabular-nums">
                            {dateValue ? formatter.format(new Date(dateValue)) : "—"}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}

              {data.count > 0 ? (
                <Link
                  href={`/leads?view=all&${bucket.buildViewAllQuery()}`}
                  className="mt-1 w-fit text-xs font-bold uppercase tracking-[.1em] text-navy-800 underline transition hover:text-[#1B4A93]"
                >
                  {t("viewAllLink", { count: data.count })}
                </Link>
              ) : null}
            </div>
          );
        })}

        {TASK_BUCKETS.map((bucket) => {
          const data: TaskAttentionBucketDto = queues[bucket.key];

          return (
            <div key={bucket.key} className="flex flex-col gap-3 rounded-3xl bg-white p-5 shadow-card">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="m-0 text-base font-extrabold text-navy-800">{bucket.title}</h2>
                  <p className="m-0 mt-0.5 text-xs text-slate-400">{bucket.description}</p>
                </div>
                <span className="shrink-0 rounded-full bg-navy-800 px-3 py-1 text-sm font-extrabold text-white tabular-nums">{data.count}</span>
              </div>

              {data.preview.length === 0 ? (
                <p className="text-sm text-slate-400">{bucket.emptyMessage}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {data.preview.map((task) => (
                    <li key={task.id}>
                      <Link
                        href={`/leads/${task.leadId}?tab=tasks`}
                        className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 px-3 py-2 transition hover:border-navy-800/20 hover:bg-navy-50"
                      >
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate text-sm font-semibold text-navy-800">{task.title}</span>
                          <span className="truncate text-xs text-slate-400">{task.leadFullName || task.leadPhoneRaw}</span>
                        </span>
                        <span title={bucket.dateLabel} className="shrink-0 text-xs text-slate-400 tabular-nums">
                          {formatter.format(new Date(task.dueAt))}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}

              {data.count > 0 ? (
                <Link
                  href={`/tasks?view=all&${bucket.viewAllQuery}`}
                  className="mt-1 w-fit text-xs font-bold uppercase tracking-[.1em] text-navy-800 underline transition hover:text-[#1B4A93]"
                >
                  {t("viewAllLink", { count: data.count })}
                </Link>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
