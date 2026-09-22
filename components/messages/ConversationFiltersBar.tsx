"use client";

import { useCallback, useRef, type ChangeEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.14em] text-slate-400";
const FIELD_INPUT =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25";

// Same debounce-only-the-free-text-field convention as components/leads/LeadFiltersBar.tsx.
const SEARCH_DEBOUNCE_MS = 350;

interface Agent {
  id: string;
  name: string;
}

export interface ConversationFiltersBarProps {
  agents: Agent[];
}

/** Task 3.4c, Step 2.1 — search by `contactPhone`, filter by assigned
 * agent. Same URL-driven (`?search=`/`?agentId=`), debounced-search-only
 * convention `LeadFiltersBar.tsx` already establishes. */
export function ConversationFiltersBar({ agents }: ConversationFiltersBarProps) {
  const t = useTranslations("MessagesAdmin.filters");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updateParams = useCallback(
    (updates: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value) params.set(key, value);
        else params.delete(key);
      }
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

  return (
    <div className="mb-6 grid grid-cols-1 gap-4 rounded-3xl bg-white p-5 shadow-card sm:grid-cols-[2fr_1fr]">
      <div>
        <label htmlFor="conversationSearch" className={FIELD_LABEL}>
          {t("searchByPhone")}
        </label>
        <input
          id="conversationSearch"
          type="text"
          placeholder={t("searchPlaceholder")}
          defaultValue={searchParams.get("search") ?? ""}
          onChange={handleSearchChange}
          className={FIELD_INPUT}
        />
      </div>
      <div>
        <label htmlFor="conversationAgent" className={FIELD_LABEL}>
          {t("assignedAgent")}
        </label>
        <select
          id="conversationAgent"
          defaultValue={searchParams.get("agentId") ?? ""}
          onChange={(e) => updateParams({ agentId: e.target.value || null })}
          className={FIELD_INPUT}
        >
          <option value="">{t("allAgents")}</option>
          {agents.map((agent) => (
            <option key={agent.id} value={agent.id}>
              {agent.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
