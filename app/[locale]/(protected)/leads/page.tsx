import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireSessionUser } from "@/lib/session";
import { getActiveServices, getActiveSources, getActiveStages, getActiveTags, getActiveTeams } from "@/lib/services/definitions";
import { getAssignableAgents, getClinicTimezone, getNeedsAttention, listLeads } from "@/app/actions/leads";
import { LeadFiltersBar } from "@/components/leads/LeadFiltersBar";
import { LeadListTable, type LeadListServiceOption, type LeadListSort } from "@/components/leads/LeadListTable";
import { NeedsAttentionBoard } from "@/components/leads/NeedsAttentionBoard";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

interface LeadsPageProps {
  searchParams: Promise<SearchParams>;
}

interface Option {
  id: string;
  label: string;
}

async function NeedsAttentionSection({ clinicTimezone }: { clinicTimezone: string }) {
  const queues = await getNeedsAttention();
  return <NeedsAttentionBoard queues={queues} clinicTimezone={clinicTimezone} />;
}

async function AllLeadsSection({
  searchParams,
  stages,
  teams,
  sources,
  services,
  serviceNames,
  tags,
  agents,
  canFilterByAgent,
  clinicTimezone,
}: {
  searchParams: SearchParams;
  stages: (Option & { color: string })[];
  teams: Option[];
  sources: Option[];
  services: Option[];
  serviceNames: LeadListServiceOption[];
  tags: Option[];
  agents: Option[];
  canFilterByAgent: boolean;
  clinicTimezone: string;
}) {
  const { rows, total } = await listLeads(searchParams);
  const page = Number(searchParams.page) || 1;
  const perPage = Number(searchParams.perPage) || 20;
  const sortParam = typeof searchParams.sort === "string" ? searchParams.sort : "";
  const sort: LeadListSort = ["created_asc", "name_asc", "name_desc"].includes(sortParam) ? (sortParam as LeadListSort) : "created_desc";

  return (
    <>
      <LeadFiltersBar
        stages={stages}
        teams={teams}
        sources={sources}
        services={services}
        tags={tags}
        agents={agents}
        canFilterByAgent={canFilterByAgent}
      />
      <LeadListTable
        rows={rows}
        total={total}
        page={page}
        perPage={perPage}
        sort={sort}
        clinicTimezone={clinicTimezone}
        now={new Date().toISOString()}
        stages={stages}
        sources={sources}
        agents={agents}
        services={serviceNames}
      />
    </>
  );
}

/**
 * Two tabs, URL-driven (`?view=attention` default, `?view=all`) — same
 * pattern as components/leads/LeadDetailTabs.tsx. Kept as plain `<Link>`s
 * (not a client tab-switcher) since a Server Component page can resolve
 * the active tab directly from `searchParams`, no client interactivity
 * needed just to pick which section to fetch and render.
 */
export default async function LeadsPage({ searchParams }: LeadsPageProps) {
  const resolvedSearchParams = await searchParams;
  const sessionUser = await requireSessionUser();
  const canFilterByAgent = sessionUser.role === "ADMIN" || sessionUser.viewAllLeads;
  const view = resolvedSearchParams.view === "all" ? "all" : "attention";

  const [stages, sources, teams, services, tags, agents, clinicTimezone, t] = await Promise.all([
    getActiveStages(sessionUser.clinicId),
    getActiveSources(sessionUser.clinicId),
    getActiveTeams(sessionUser.clinicId),
    getActiveServices(sessionUser.clinicId),
    getActiveTags(sessionUser.clinicId),
    getAssignableAgents(),
    getClinicTimezone(),
    getTranslations("Leads"),
  ]);

  const stageOptions = stages.map((stage) => ({ id: stage.id, label: stage.name, color: stage.color }));
  const teamOptions = teams.map((team) => ({ id: team.id, label: team.name }));
  const sourceOptions = sources.map((source) => ({ id: source.id, label: source.name }));
  const serviceOptions = services.map((service) => ({ id: service.id, label: service.nameEn }));
  const serviceNames = services.map((service) => ({ id: service.id, nameEn: service.nameEn, nameTr: service.nameTr }));
  const tagOptions = tags.map((tag) => ({ id: tag.id, label: tag.label }));
  const agentOptions = agents.map((agent) => ({ id: agent.id, label: agent.name }));

  return (
    <main className="mx-auto w-full max-w-[1240px] px-4 py-12 sm:px-6">
      <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
          <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{t("title")}</h1>
        </div>
        <Link
          href="/leads/create"
          className="w-fit rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300"
        >
          {t("newLeadButton")}
        </Link>
      </div>

      <div className="mb-6 flex gap-1 border-b border-slate-200">
        <Link
          href="/leads?view=attention"
          className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-bold transition ${
            view === "attention" ? "border-navy-800 text-navy-800" : "border-transparent text-slate-400 hover:text-navy-800"
          }`}
        >
          {t("tabs.needsAttention")}
        </Link>
        <Link
          href="/leads?view=all"
          className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-bold transition ${
            view === "all" ? "border-navy-800 text-navy-800" : "border-transparent text-slate-400 hover:text-navy-800"
          }`}
        >
          {t("tabs.allLeads")}
        </Link>
      </div>

      {view === "attention" ? (
        <NeedsAttentionSection clinicTimezone={clinicTimezone} />
      ) : (
        <AllLeadsSection
          searchParams={resolvedSearchParams}
          stages={stageOptions}
          teams={teamOptions}
          sources={sourceOptions}
          services={serviceOptions}
          serviceNames={serviceNames}
          tags={tagOptions}
          agents={agentOptions}
          canFilterByAgent={canFilterByAgent}
          clinicTimezone={clinicTimezone}
        />
      )}
    </main>
  );
}
