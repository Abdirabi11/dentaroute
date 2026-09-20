"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { formatDuration } from "@/lib/format-duration";
import type { AgentSpeedMetricsRow } from "@/lib/services/reports";

/** Same ">24 hours" wording the task spec itself calls out for first
 * contact — applied uniformly to all three speed columns rather than
 * inventing a separate, unspecified threshold per milestone. "Exceptionally
 * fast" is the inverse extreme: well inside a normal same-day response. */
const SLOW_THRESHOLD_MS = 24 * 60 * 60 * 1000;
const FAST_THRESHOLD_MS = 60 * 60 * 1000;

function speedClass(ms: number | null): string {
  if (ms === null) return "text-slate-400 dark:text-muted-foreground";
  if (ms > SLOW_THRESHOLD_MS) return "font-bold text-orange-600 dark:text-orange-400";
  if (ms < FAST_THRESHOLD_MS) return "font-bold text-emerald-600 dark:text-emerald-400";
  return "text-navy-800 dark:text-foreground";
}

type SortKey = "totalLeads" | "avgTimeToFirstContactMs" | "avgTimeToPlanMs" | "avgTimeToOfferMs";

interface Column {
  key: SortKey;
  label: string;
}

/**
 * Task (Agent Speed & Performance Metrics), Step 4 — the leaderboard table
 * itself. A Client Component only for sortable columns (click a header to
 * re-rank); the data itself is server-fetched once and passed in as a
 * plain prop, not re-fetched here. `null` averages (an agent with no leads
 * yet past that milestone) always sort to the bottom, regardless of
 * direction — an unknown speed isn't "the fastest."
 */
export function AgentSpeedLeaderboard({ agents }: { agents: AgentSpeedMetricsRow[] }) {
  const t = useTranslations("Reports");
  const [sortKey, setSortKey] = useState<SortKey>("totalLeads");
  const [sortDesc, setSortDesc] = useState(true);

  const columns: Column[] = [
    { key: "totalLeads", label: t("leaderboard.columnLeadsHandled") },
    { key: "avgTimeToFirstContactMs", label: t("leaderboard.columnAvgFirstContact") },
    { key: "avgTimeToPlanMs", label: t("leaderboard.columnAvgPlan") },
    { key: "avgTimeToOfferMs", label: t("leaderboard.columnAvgOffer") },
  ];

  const sorted = useMemo(() => {
    return [...agents].sort((a, b) => {
      const aValue = a[sortKey];
      const bValue = b[sortKey];
      if (aValue === null && bValue === null) return 0;
      if (aValue === null) return 1;
      if (bValue === null) return -1;
      return sortDesc ? bValue - aValue : aValue - bValue;
    });
  }, [agents, sortKey, sortDesc]);

  const handleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDesc((v) => !v);
    } else {
      setSortKey(key);
      setSortDesc(true);
    }
  };

  if (agents.length === 0) {
    return (
      <div className="rounded-3xl bg-white p-8 text-center text-sm text-slate-400 shadow-card dark:bg-card dark:text-muted-foreground">
        {t("leaderboard.emptyState")}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-3xl bg-white shadow-card dark:bg-card">
      <table className="w-full min-w-[720px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-slate-100 dark:border-border">
            <th className="px-6 py-4 text-[10px] font-bold uppercase tracking-[.18em] text-slate-400">{t("leaderboard.columnAgent")}</th>
            {columns.map((column) => (
              <th key={column.key} className="px-6 py-4 text-[10px] font-bold uppercase tracking-[.18em] text-slate-400">
                <button
                  type="button"
                  onClick={() => handleSort(column.key)}
                  className="inline-flex items-center gap-1 transition hover:text-navy-800 dark:hover:text-foreground"
                >
                  {column.label}
                  {sortKey === column.key ? <span className="text-gold-400">{sortDesc ? "↓" : "↑"}</span> : null}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((agent) => (
            <tr key={agent.agentId} className="border-b border-slate-50 last:border-0 dark:border-border/50">
              <td className="px-6 py-4 font-bold text-navy-800 dark:text-foreground">{agent.agentName}</td>
              <td className="px-6 py-4 text-navy-800 dark:text-foreground">{agent.totalLeads}</td>
              <td className={`px-6 py-4 ${speedClass(agent.avgTimeToFirstContactMs)}`}>
                {formatDuration(agent.avgTimeToFirstContactMs)}
              </td>
              <td className={`px-6 py-4 ${speedClass(agent.avgTimeToPlanMs)}`}>{formatDuration(agent.avgTimeToPlanMs)}</td>
              <td className={`px-6 py-4 ${speedClass(agent.avgTimeToOfferMs)}`}>{formatDuration(agent.avgTimeToOfferMs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
