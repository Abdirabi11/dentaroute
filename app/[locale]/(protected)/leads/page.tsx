import Link from "next/link";
import { requireSessionUser } from "@/lib/session";
import { getActiveServices, getActiveSources, getActiveStages, getActiveTeams } from "@/lib/services/definitions";
import { getAssignableAgents, getClinicTimezone, listLeads } from "@/app/actions/leads";
import { LeadFiltersBar } from "@/components/leads/LeadFiltersBar";
import { LeadListTable } from "@/components/leads/LeadListTable";

export const dynamic = "force-dynamic";

interface LeadsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function LeadsPage({ searchParams }: LeadsPageProps) {
  const resolvedSearchParams = await searchParams;
  const sessionUser = await requireSessionUser();
  const canFilterByAgent = sessionUser.role === "ADMIN" || sessionUser.viewAllLeads;

  const [{ rows, total }, stages, sources, teams, services, agents, clinicTimezone] = await Promise.all([
    listLeads(resolvedSearchParams),
    getActiveStages(sessionUser.clinicId),
    getActiveSources(sessionUser.clinicId),
    getActiveTeams(sessionUser.clinicId),
    getActiveServices(sessionUser.clinicId),
    getAssignableAgents(),
    getClinicTimezone(),
  ]);

  const page = Number(resolvedSearchParams.page) || 1;
  const perPage = Number(resolvedSearchParams.perPage) || 20;

  return (
    <main className="mx-auto w-full max-w-[1240px] px-4 py-12 sm:px-6">
      <div className="mb-8 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">CRM</span>
          <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">Leads</h1>
          <p className="m-0 max-w-[60ch] text-sm text-slate-500">Every prospective patient captured so far, filterable and paginated.</p>
        </div>
        <Link
          href="/leads/create"
          className="w-fit rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300"
        >
          + New Lead
        </Link>
      </div>

      <LeadFiltersBar
        stages={stages.map((stage) => ({ id: stage.id, label: stage.name }))}
        teams={teams.map((team) => ({ id: team.id, label: team.name }))}
        sources={sources.map((source) => ({ id: source.id, label: source.name }))}
        services={services.map((service) => ({ id: service.id, label: service.nameEn }))}
        agents={agents.map((agent) => ({ id: agent.id, label: agent.name }))}
        canFilterByAgent={canFilterByAgent}
      />

      <LeadListTable rows={rows} total={total} page={page} perPage={perPage} clinicTimezone={clinicTimezone} />
    </main>
  );
}
