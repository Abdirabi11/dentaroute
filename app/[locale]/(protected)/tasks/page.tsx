import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireSessionUser } from "@/lib/session";
import { getAssignableAgents, getClinicTimezone } from "@/app/actions/leads";
import { listTasks } from "@/app/actions/tasks";
import { TaskFiltersBar } from "@/components/tasks/TaskFiltersBar";
import { TasksListTable } from "@/components/tasks/TasksListTable";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

interface TasksPageProps {
  searchParams: Promise<SearchParams>;
}

/**
 * Global Tasks page — every task across the clinic, independent of any one
 * Lead (contrast `LeadTasksTab.tsx`, which is scoped to a single Lead's own
 * tasks). `?view=mine`/`?view=all` is a *scope* toggle here (unlike
 * `/leads`'s own `?view=attention`/`?view=all`, which picks a *section* —
 * the underlying query there is always independently scoped server-side
 * regardless of the tab). "All Tasks" only actually appears — and only
 * actually widens the query — for a caller who can see every clinic
 * member's leads/tasks (`viewAllLeads`/ADMIN, the same flag `listLeads`
 * already reuses per plan-phase2.md §6.5); everyone else always sees their
 * own, with no tab to switch away from it.
 */
export default async function TasksPage({ searchParams }: TasksPageProps) {
  const resolvedSearchParams = await searchParams;
  const sessionUser = await requireSessionUser();
  const canViewAll = sessionUser.role === "ADMIN" || sessionUser.viewAllLeads;
  const view = canViewAll && resolvedSearchParams.view === "all" ? "all" : "mine";

  const [{ rows, total }, agents, clinicTimezone, t] = await Promise.all([
    listTasks(resolvedSearchParams),
    getAssignableAgents(),
    getClinicTimezone(),
    getTranslations("Tasks"),
  ]);

  const page = Number(resolvedSearchParams.page) || 1;
  const perPage = Number(resolvedSearchParams.perPage) || 20;
  const agentOptions = agents.map((agent) => ({ id: agent.id, label: agent.name }));

  return (
    <main className="mx-auto w-full max-w-[1240px] px-4 py-12 sm:px-6">
      <div className="mb-6 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{t("title")}</h1>
      </div>

      {canViewAll ? (
        <div className="mb-6 flex gap-1 border-b border-slate-200">
          <Link
            href="/tasks?view=mine"
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-bold transition ${
              view === "mine" ? "border-navy-800 text-navy-800" : "border-transparent text-slate-400 hover:text-navy-800"
            }`}
          >
            {t("tabs.mine")}
          </Link>
          <Link
            href="/tasks?view=all"
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-bold transition ${
              view === "all" ? "border-navy-800 text-navy-800" : "border-transparent text-slate-400 hover:text-navy-800"
            }`}
          >
            {t("tabs.all")}
          </Link>
        </div>
      ) : null}

      <TaskFiltersBar agents={agentOptions} canFilterByAgent={view === "all"} />
      <TasksListTable rows={rows} total={total} page={page} perPage={perPage} clinicTimezone={clinicTimezone} />
    </main>
  );
}
