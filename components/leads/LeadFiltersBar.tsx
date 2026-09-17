"use client";

import { useCallback, useRef, type ChangeEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.14em] text-slate-400";
const FIELD_INPUT =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25";

// Debounced independently of every other filter — a `<select>`/`<input
// type="date">` change is one discrete action and should navigate right
// away, but every keystroke in the free-text search box navigating
// immediately would refetch the whole list on every character.
const SEARCH_DEBOUNCE_MS = 350;

interface Option {
  id: string;
  label: string;
}

export interface LeadFiltersBarProps {
  stages: Option[];
  teams: Option[];
  sources: Option[];
  services: Option[];
  tags: Option[];
  agents: Option[];
  /** Hides the "Agent" filter entirely when the caller can't see other
   * agents' leads anyway (lib/services/leads.ts's `listLeads` already
   * ignores `agentId` server-side in that case — this is a UX
   * simplification on top of that real boundary, not the boundary
   * itself). */
  canFilterByAgent: boolean;
}

export function LeadFiltersBar({ stages, teams, sources, services, tags, agents, canFilterByAgent }: LeadFiltersBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const searchParamValue = searchParams.get("search") ?? "";
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const handleSearchChange = (e: ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => updateParams({ search: value || null }), SEARCH_DEBOUNCE_MS);
  };

  const handleSelectChange = (key: string) => (e: ChangeEvent<HTMLSelectElement>) =>
    updateParams({ [key]: e.target.value || null });
  const handleDateChange = (key: string) => (e: ChangeEvent<HTMLInputElement>) =>
    updateParams({ [key]: e.target.value || null });
  const handleCleanupToggle = (e: ChangeEvent<HTMLInputElement>) =>
    updateParams({ needsCleanup: e.target.checked ? "true" : null });

  const handleClearAll = () => {
    router.push(pathname);
  };

  const hasActiveFilters = Array.from(searchParams.keys()).some((key) => key !== "page" && key !== "perPage");

  return (
    <div className="mb-6 flex flex-col gap-4 rounded-4xl bg-white p-5 shadow-card">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <label htmlFor="leadSearch" className={FIELD_LABEL}>
            Search
          </label>
          <input
            // Uncontrolled, keyed to the URL's own `search` value: typing
            // updates the DOM natively with no re-render per keystroke,
            // and this component's *own* debounced push eventually makes
            // `searchParamValue` match what's already displayed (a no-op
            // remount) — while an *external* change (Clear filters,
            // browser back/forward) changes the key and genuinely resets
            // the field. No synced `useState`/`useEffect` needed for either
            // case.
            key={searchParamValue}
            id="leadSearch"
            defaultValue={searchParamValue}
            onChange={handleSearchChange}
            placeholder="Name, phone, email…"
            className={FIELD_INPUT}
          />
        </div>

        <div>
          <label htmlFor="leadStage" className={FIELD_LABEL}>
            Stage
          </label>
          <select id="leadStage" value={searchParams.get("stageId") ?? ""} onChange={handleSelectChange("stageId")} className={FIELD_INPUT}>
            <option value="">All stages</option>
            {stages.map((stage) => (
              <option key={stage.id} value={stage.id}>
                {stage.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="leadSource" className={FIELD_LABEL}>
            Source
          </label>
          <select id="leadSource" value={searchParams.get("sourceId") ?? ""} onChange={handleSelectChange("sourceId")} className={FIELD_INPUT}>
            <option value="">All sources</option>
            {sources.map((source) => (
              <option key={source.id} value={source.id}>
                {source.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="leadTeam" className={FIELD_LABEL}>
            Team
          </label>
          <select id="leadTeam" value={searchParams.get("teamId") ?? ""} onChange={handleSelectChange("teamId")} className={FIELD_INPUT}>
            <option value="">All teams</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="leadService" className={FIELD_LABEL}>
            Service
          </label>
          <select id="leadService" value={searchParams.get("serviceId") ?? ""} onChange={handleSelectChange("serviceId")} className={FIELD_INPUT}>
            <option value="">All services</option>
            {services.map((service) => (
              <option key={service.id} value={service.id}>
                {service.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="leadTag" className={FIELD_LABEL}>
            Tag
          </label>
          <select id="leadTag" value={searchParams.get("tagId") ?? ""} onChange={handleSelectChange("tagId")} className={FIELD_INPUT}>
            <option value="">All tags</option>
            {tags.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.label}
              </option>
            ))}
          </select>
        </div>

        {canFilterByAgent ? (
          <div>
            <label htmlFor="leadAgent" className={FIELD_LABEL}>
              Assigned agent
            </label>
            <select id="leadAgent" value={searchParams.get("agentId") ?? ""} onChange={handleSelectChange("agentId")} className={FIELD_INPUT}>
              <option value="">All agents</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.label}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div>
          <label htmlFor="leadDateFrom" className={FIELD_LABEL}>
            Created from
          </label>
          <input
            id="leadDateFrom"
            type="date"
            value={searchParams.get("dateFrom") ?? ""}
            onChange={handleDateChange("dateFrom")}
            className={FIELD_INPUT}
          />
        </div>

        <div>
          <label htmlFor="leadDateTo" className={FIELD_LABEL}>
            Created to
          </label>
          <input
            id="leadDateTo"
            type="date"
            value={searchParams.get("dateTo") ?? ""}
            onChange={handleDateChange("dateTo")}
            className={FIELD_INPUT}
          />
        </div>

        <div>
          <label htmlFor="leadOpDateFrom" className={FIELD_LABEL}>
            Operation from
          </label>
          <input
            id="leadOpDateFrom"
            type="date"
            value={searchParams.get("opDateFrom") ?? ""}
            onChange={handleDateChange("opDateFrom")}
            className={FIELD_INPUT}
          />
        </div>

        <div>
          <label htmlFor="leadOpDateTo" className={FIELD_LABEL}>
            Operation to
          </label>
          <input
            id="leadOpDateTo"
            type="date"
            value={searchParams.get("opDateTo") ?? ""}
            onChange={handleDateChange("opDateTo")}
            className={FIELD_INPUT}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
          <input type="checkbox" checked={searchParams.get("needsCleanup") === "true"} onChange={handleCleanupToggle} />
          Needs cleanup (invalid phone)
        </label>
        {hasActiveFilters ? (
          <button
            type="button"
            onClick={handleClearAll}
            className="text-xs font-bold uppercase tracking-[.1em] text-slate-400 transition hover:text-navy-800"
          >
            Clear filters
          </button>
        ) : null}
      </div>
    </div>
  );
}
