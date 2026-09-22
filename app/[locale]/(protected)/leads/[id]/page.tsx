import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireSessionUser } from "@/lib/session";
import { getActiveServices, getActiveStages, getActiveTags, getActiveTeams } from "@/lib/services/definitions";
import { getAssignableAgents, getClinicTimezone, getLeadById } from "@/app/actions/leads";
import { getLeadTasks } from "@/app/actions/tasks";
import { LeadInlineEditBar } from "@/components/leads/LeadInlineEditBar";
import { LeadDetailTabs } from "@/components/leads/LeadDetailTabs";
import { TagPicker } from "@/components/leads/TagPicker";

export const dynamic = "force-dynamic";

interface LeadDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function LeadDetailPage({ params }: LeadDetailPageProps) {
  const { id } = await params;
  const t = await getTranslations("Leads");
  const sessionUser = await requireSessionUser();

  const lead = await getLeadById(id);
  if (!lead) notFound();

  const [stages, teams, services, tags, agents, tasks, clinicTimezone] = await Promise.all([
    getActiveStages(sessionUser.clinicId),
    getActiveTeams(sessionUser.clinicId),
    getActiveServices(sessionUser.clinicId),
    getActiveTags(sessionUser.clinicId),
    getAssignableAgents(),
    getLeadTasks(id),
    getClinicTimezone(),
  ]);

  const stageOptions = stages.map((stage) => ({ id: stage.id, label: stage.name }));
  const teamOptions = teams.map((team) => ({ id: team.id, label: team.name }));
  const serviceOptions = services.map((service) => ({ id: service.id, label: service.nameEn }));
  const tagOptions = tags.map((tag) => ({ id: tag.id, label: tag.label, color: tag.color }));
  const agentOptions = agents.map((agent) => ({ id: agent.id, label: agent.name }));

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <Link href="/leads" className="text-xs font-bold uppercase tracking-[.12em] text-slate-400 transition hover:text-navy-800">
        {t("detail.backLink")}
      </Link>

      <div className="mt-4 mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
          <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{lead.fullName || t("detail.unnamedLead")}</h1>
          <p className="m-0 text-sm font-semibold text-slate-500 tabular-nums">
            {lead.phoneRaw}
            {lead.phoneInvalid ? <span className="ml-2 text-xs font-bold uppercase text-red-500">{t("detail.invalid")}</span> : null}
            {lead.country ? ` · ${lead.country}` : ""}
          </p>
          {lead.email ? <p className="m-0 text-sm text-slate-500">{lead.email}</p> : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {lead.patient ? (
            <Link
              href={`/patients/${lead.patient.id}`}
              className="w-fit shrink-0 rounded-full border border-navy-800/20 bg-white px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-navy-800 shadow-sm transition hover:bg-navy-50"
            >
              {t("detail.viewPatientRecord")}
            </Link>
          ) : (
            <Link
              href={`/leads/${id}/convert`}
              className="w-fit shrink-0 rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300"
            >
              {t("detail.convertToPatient")}
            </Link>
          )}

          {/* Task 17 Step 4 — only once the lead is actually WON; within
              that, disabled with an explanatory tooltip until there's a
              real `patientId` to schedule the trip against (this lead
              hasn't been converted yet — see the Convert button above). */}
          {lead.stage.kind === "WON" ? (
            lead.patient ? (
              <Link
                href={`/operations/new?patientId=${lead.patient.id}`}
                className="w-fit shrink-0 rounded-full border border-navy-800/20 bg-white px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-navy-800 shadow-sm transition hover:bg-navy-50"
              >
                {t("detail.scheduleTrip")}
              </Link>
            ) : (
              <span
                title={t("detail.scheduleTripTooltip")}
                className="w-fit shrink-0 cursor-not-allowed rounded-full border border-slate-200 bg-slate-50 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-slate-400"
              >
                {t("detail.scheduleTrip")}
              </span>
            )
          ) : null}
        </div>
      </div>

      <LeadInlineEditBar lead={lead} stages={stageOptions} teams={teamOptions} agents={agentOptions} />

      <TagPicker lead={lead} activeTags={tagOptions} />

      <LeadDetailTabs
        lead={lead}
        stages={stageOptions}
        teams={teamOptions}
        agents={agentOptions}
        activeServices={serviceOptions}
        tasks={tasks}
        currentUserId={sessionUser.id}
        clinicTimezone={clinicTimezone}
      />
    </main>
  );
}
