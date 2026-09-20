"use client";

import { useCallback, type ChangeEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.14em] text-slate-400";
const FIELD_INPUT =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25";

interface Option {
  id: string;
  label: string;
}

const STATUS_VALUES = ["OPEN", "DONE", "CANCELLED"] as const;

export interface TaskFiltersBarProps {
  agents: Option[];
  /** Hides the "Assigned agent" filter entirely when the caller is viewing
   * their own tasks anyway (`listTasks` already ignores `agentId` server-
   * side in that case) — same UX-simplification-only reasoning as
   * `LeadFiltersBar`'s own `canFilterByAgent`. */
  canFilterByAgent: boolean;
}

export function TaskFiltersBar({ agents, canFilterByAgent }: TaskFiltersBarProps) {
  const t = useTranslations("Tasks");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const statusOptions = STATUS_VALUES.map((value) => ({ value, label: t(`filters.statusOptions.${value}`) }));

  const updateParams = useCallback(
    (updates: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value) params.set(key, value);
        else params.delete(key);
      }
      // Any filter change invalidates whatever page you were on.
      params.delete("page");
      router.push(params.size > 0 ? `${pathname}?${params.toString()}` : pathname);
    },
    [pathname, router, searchParams],
  );

  const handleSelectChange = (key: string) => (e: ChangeEvent<HTMLSelectElement>) => updateParams({ [key]: e.target.value || null });
  const handleDateChange = (key: string) => (e: ChangeEvent<HTMLInputElement>) => updateParams({ [key]: e.target.value || null });

  const handleClearAll = () => {
    // `view` (the mine/all tab) is deliberately preserved — "clear
    // filters" resets status/date/agent, not which tab you're on.
    const view = searchParams.get("view");
    const params = new URLSearchParams();
    if (view) params.set("view", view);
    router.push(params.size > 0 ? `${pathname}?${params.toString()}` : pathname);
  };

  const hasActiveFilters = Array.from(searchParams.keys()).some((key) => !["page", "perPage", "view"].includes(key));

  return (
    <div className="mb-6 flex flex-col gap-4 rounded-4xl bg-white p-5 shadow-card">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="taskStatus" className={FIELD_LABEL}>
            {t("filters.statusLabel")}
          </label>
          <select id="taskStatus" value={searchParams.get("status") ?? ""} onChange={handleSelectChange("status")} className={FIELD_INPUT}>
            <option value="">{t("filters.allStatuses")}</option>
            {statusOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="taskDueFrom" className={FIELD_LABEL}>
            {t("filters.dueFromLabel")}
          </label>
          <input
            id="taskDueFrom"
            type="date"
            value={searchParams.get("dateFrom") ?? ""}
            onChange={handleDateChange("dateFrom")}
            className={FIELD_INPUT}
          />
        </div>

        <div>
          <label htmlFor="taskDueTo" className={FIELD_LABEL}>
            {t("filters.dueToLabel")}
          </label>
          <input
            id="taskDueTo"
            type="date"
            value={searchParams.get("dateTo") ?? ""}
            onChange={handleDateChange("dateTo")}
            className={FIELD_INPUT}
          />
        </div>

        {canFilterByAgent ? (
          <div>
            <label htmlFor="taskAgent" className={FIELD_LABEL}>
              {t("filters.agentLabel")}
            </label>
            <select id="taskAgent" value={searchParams.get("agentId") ?? ""} onChange={handleSelectChange("agentId")} className={FIELD_INPUT}>
              <option value="">{t("filters.allAgents")}</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.label}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      {hasActiveFilters ? (
        <div className="flex justify-end border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={handleClearAll}
            className="text-xs font-bold uppercase tracking-[.1em] text-slate-400 transition hover:text-navy-800"
          >
            {t("filters.clearFilters")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
