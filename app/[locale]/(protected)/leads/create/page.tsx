import { requireSessionUser } from "@/lib/session";
import { getActiveServices, getActiveSources, getActiveStages, getActiveTeams } from "@/lib/services/definitions";
import { getAssignableAgents } from "@/app/actions/leads";
import { LeadCreateForm } from "./LeadCreateForm";

export const dynamic = "force-dynamic";

export default async function CreateLeadPage() {
  const sessionUser = await requireSessionUser();

  const [stages, sources, teams, services, agents] = await Promise.all([
    getActiveStages(sessionUser.clinicId),
    getActiveSources(sessionUser.clinicId),
    getActiveTeams(sessionUser.clinicId),
    getActiveServices(sessionUser.clinicId),
    getAssignableAgents(),
  ]);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <div className="mb-8 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Leads</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">New Lead</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">Capture a new prospective patient and route them into the pipeline.</p>
      </div>
      <LeadCreateForm
        stages={stages}
        sources={sources}
        teams={teams}
        services={services}
        agents={agents}
        currentUserId={sessionUser.id}
      />
    </main>
  );
}
