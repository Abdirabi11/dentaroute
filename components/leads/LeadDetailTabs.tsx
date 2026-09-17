"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { LeadDetailDto } from "@/app/actions/leads";
import type { TaskDto } from "@/app/actions/tasks";
import { LeadActivityTab } from "./LeadActivityTab";
import { LeadInfoTab } from "./LeadInfoTab";
import { LeadServicesTab } from "./LeadServicesTab";
import { LeadOffersTab } from "./LeadOffersTab";
import { LeadTasksTab } from "./LeadTasksTab";

interface Option {
  id: string;
  label: string;
}

const TABS = [
  { id: "activity", label: "Activity" },
  { id: "info", label: "Info" },
  { id: "services", label: "Services" },
  { id: "tasks", label: "Tasks" },
  { id: "offers", label: "Offers" },
] as const;

type TabId = (typeof TABS)[number]["id"];

function isTabId(value: string | null): value is TabId {
  return TABS.some((tab) => tab.id === value);
}

interface LeadDetailTabsProps {
  lead: LeadDetailDto;
  stages: Option[];
  teams: Option[];
  agents: Option[];
  activeServices: Option[];
  tasks: TaskDto[];
  currentUserId: string;
  clinicTimezone: string;
}

/** URL-driven (`?tab=`), not local state — Task 10's own spec allows
 * either, but a URL param makes a given tab shareable/refreshable, same
 * reasoning as every other filter/pagination param in this app
 * (components/leads/LeadFiltersBar.tsx). Defaults to "activity" (Task 10
 * Step 3's own "Activity Tab (Default)") when absent. */
export function LeadDetailTabs({
  lead,
  stages,
  teams,
  agents,
  activeServices,
  tasks,
  currentUserId,
  clinicTimezone,
}: LeadDetailTabsProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const rawTab = searchParams.get("tab");
  const activeTab: TabId = isTabId(rawTab) ? rawTab : "activity";

  const setTab = (tab: TabId) => {
    const params = new URLSearchParams(searchParams.toString());
    if (tab === "activity") params.delete("tab");
    else params.set("tab", tab);
    router.push(params.size > 0 ? `${pathname}?${params.toString()}` : pathname);
  };

  return (
    <div>
      <div className="mb-6 flex gap-1 border-b border-slate-200">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setTab(tab.id)}
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-bold transition ${
              activeTab === tab.id ? "border-navy-800 text-navy-800" : "border-transparent text-slate-400 hover:text-navy-800"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "activity" ? (
        <LeadActivityTab lead={lead} stages={stages} teams={teams} agents={agents} services={activeServices} />
      ) : null}
      {activeTab === "info" ? <LeadInfoTab lead={lead} /> : null}
      {activeTab === "services" ? <LeadServicesTab lead={lead} activeServices={activeServices} /> : null}
      {activeTab === "tasks" ? (
        <LeadTasksTab lead={lead} tasks={tasks} agents={agents} currentUserId={currentUserId} clinicTimezone={clinicTimezone} />
      ) : null}
      {activeTab === "offers" ? <LeadOffersTab lead={lead} /> : null}
    </div>
  );
}
